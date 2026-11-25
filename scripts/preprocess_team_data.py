import argparse
import ast
import base64
import csv
import hashlib
import io
import json
import re
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree


NS = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "rel": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "pkg": "http://schemas.openxmlformats.org/package/2006/relationships",
}


def column_index(reference):
    letters = re.match(r"[A-Z]+", reference).group(0)
    index = 0
    for character in letters:
        index = index * 26 + ord(character) - ord("A") + 1
    return index - 1


def workbook_sheets(path):
    with zipfile.ZipFile(path) as workbook:
        document = ElementTree.fromstring(workbook.read("xl/workbook.xml"))
        relationships = ElementTree.fromstring(workbook.read("xl/_rels/workbook.xml.rels"))
        targets = {item.attrib["Id"]: item.attrib["Target"] for item in relationships}
        shared_strings = []
        if "xl/sharedStrings.xml" in workbook.namelist():
            strings = ElementTree.fromstring(workbook.read("xl/sharedStrings.xml"))
            shared_strings = [
                "".join(part.text or "" for part in item.findall(".//main:t", NS))
                for item in strings.findall("main:si", NS)
            ]

        sheets = {}
        for sheet in document.findall("main:sheets/main:sheet", NS):
            target = targets[sheet.attrib[f"{{{NS['rel']}}}id"]].lstrip("/")
            sheet_path = target if target.startswith("xl/") else f"xl/{target}"
            root = ElementTree.fromstring(workbook.read(sheet_path))
            xml_rows = root.findall(".//main:sheetData/main:row", NS)
            values = []
            for xml_row in xml_rows:
                row = []
                for cell in xml_row.findall("main:c", NS):
                    index = column_index(cell.attrib["r"])
                    while len(row) <= index:
                        row.append("")
                    if cell.attrib.get("t") == "inlineStr":
                        value = "".join(
                            part.text or "" for part in cell.findall(".//main:t", NS)
                        )
                    else:
                        value_node = cell.find("main:v", NS)
                        value = value_node.text if value_node is not None else ""
                        if cell.attrib.get("t") == "s" and value:
                            value = shared_strings[int(value)]
                    row[index] = value
                values.append(row)
            if not values:
                sheets[sheet.attrib["name"]] = []
                continue
            width = max(len(row) for row in values)
            headers = [str(value).strip() for value in values[0] + [""] * (width - len(values[0]))]
            records = []
            for row in values[1:]:
                row += [""] * (width - len(row))
                if any(value != "" for value in row):
                    records.append(dict(zip(headers, row)))
            sheets[sheet.attrib["name"]] = records
        return sheets


def workbook_rows(path, sheet_name):
    with zipfile.ZipFile(path) as workbook:
        document = ElementTree.fromstring(workbook.read("xl/workbook.xml"))
        relationships = ElementTree.fromstring(workbook.read("xl/_rels/workbook.xml.rels"))
        targets = {item.attrib["Id"]: item.attrib["Target"] for item in relationships}
        shared_strings = []
        if "xl/sharedStrings.xml" in workbook.namelist():
            strings = ElementTree.fromstring(workbook.read("xl/sharedStrings.xml"))
            shared_strings = [
                "".join(part.text or "" for part in item.findall(".//main:t", NS))
                for item in strings.findall("main:si", NS)
            ]

        sheet = next(
            (item for item in document.findall("main:sheets/main:sheet", NS)
             if item.attrib["name"] == sheet_name),
            None,
        )
        if sheet is None:
            raise ValueError(f"Workbook sheet {sheet_name!r} is missing from {path.name}.")
        target = targets[sheet.attrib[f"{{{NS['rel']}}}id"]].lstrip("/")
        sheet_path = target if target.startswith("xl/") else f"xl/{target}"
        root = ElementTree.fromstring(workbook.read(sheet_path))
        rows = []
        for xml_row in root.findall(".//main:sheetData/main:row", NS):
            values = []
            for cell in xml_row.findall("main:c", NS):
                index = column_index(cell.attrib["r"])
                while len(values) <= index:
                    values.append("")
                if cell.attrib.get("t") == "inlineStr":
                    value = "".join(
                        part.text or "" for part in cell.findall(".//main:t", NS)
                    )
                else:
                    value_node = cell.find("main:v", NS)
                    value = value_node.text if value_node is not None else ""
                    if cell.attrib.get("t") == "s" and value:
                        value = shared_strings[int(value)]
                values[index] = value
            rows.append(values)
        return rows


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def split_ids(value):
    return [part.strip() for part in re.split(r"[;,]", str(value or "")) if part.strip()]


def record_digest(record):
    encoded = json.dumps(record, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()[:20]


def workbook_provenance(sheets, source_path, source_file, sheet_name):
    metadata = {}
    summary = sheets.get("Summary", [])
    for row in summary:
        values = list(row.values())
        if len(values) >= 2 and values[0]:
            metadata[str(values[0])] = values[1]
    metrics = sheets.get("Run Metrics", [])
    if metrics:
        metadata.update({key: value for key, value in metrics[0].items() if key})
    engine_version = next(
        (
            value
            for key, value in metadata.items()
            if "engine" in key.lower() and "version" in key.lower() and value
        ),
        "",
    )
    run_date = next(
        (
            value
            for key, value in metadata.items()
            if re.search(r"\bdate\b", key.lower())
            and re.search(r"\b(?:run|source)\b", key.lower())
            and value
        ),
        "",
    )
    return {
        "sourceFile": source_file,
        "sourceSheet": sheet_name,
        "engineVersion": engine_version or "Not supplied",
        "sourceRunDate": run_date or "Not supplied",
        "sourceFileModifiedAt": datetime.fromtimestamp(
            source_path.stat().st_mtime, timezone.utc
        ).isoformat(),
        "metadata": metadata,
    }


def identity_key(dataset_id, version, record):
    source_identity = {
        "sourceRecordIdentity": record.get("Finding") or record.get("Drawing ID", ""),
        "drawingIds": split_ids(record.get("Drawing ID")),
        "specificationIds": split_ids(record.get("Specification ID")),
        "property": record.get("Property", ""),
        "identicalRecordOccurrence": record.get("_sourceOccurrence", 1),
        "recordDigest": record_digest(record),
    }
    return f"{dataset_id}:{version}:{record_digest(source_identity)}"


def identify_exact_occurrences(records):
    digest_counts = {}
    for record in records:
        digest = record_digest(record)
        digest_counts[digest] = digest_counts.get(digest, 0) + 1
    seen = {}
    identified = []
    for record in records:
        digest = record_digest(record)
        seen[digest] = seen.get(digest, 0) + 1
        identified.append(
            {
                **record,
                "_sourceOccurrence": seen[digest],
                "_sourceOccurrenceCount": digest_counts[digest],
            }
            if digest_counts[digest] > 1
            else record
        )
    return identified, sum(count - 1 for count in digest_counts.values() if count > 1)


def normalize_record(dataset_id, version, record, provenance):
    drawing_ids = split_ids(record.get("Drawing ID"))
    specification_ids = split_ids(record.get("Specification ID"))
    source_identity = record.get("Finding") or record.get("Drawing ID", "")
    occurrence = record.get("_sourceOccurrence", 1)
    occurrence_count = record.get("_sourceOccurrenceCount", 1)
    if occurrence_count > 1:
        source_identity = f"{source_identity} [identical source occurrence {occurrence} of {occurrence_count}]"
    return {
        "reviewKey": identity_key(dataset_id, version, record),
        "sourceIdentity": source_identity,
        "sourceOccurrence": occurrence,
        "drawingIds": drawing_ids,
        "specificationIds": specification_ids,
        "property": record.get("Property", ""),
        "drawingAssembly": record.get("Drawing Assembly", ""),
        "specificationAssembly": record.get("Specification Assembly", ""),
        "drawingMaterial": record.get("Drawing Material", ""),
        "specificationMaterial": record.get("Specification Material", ""),
        "drawingValue": record.get("Drawing Value", ""),
        "specificationValue": record.get("Specification Value", ""),
        "drawingComparator": record.get("Drawing Comparator", ""),
        "specificationComparator": record.get("Specification Comparator", ""),
        "similarity": record.get("Similarity", ""),
        "evidenceScore": record.get("Evidence Score", ""),
        "confidence": record.get("Confidence", ""),
        "assessment": record.get("Decision") or record.get("System Assessment", ""),
        "reason": record.get("Reason", ""),
        "validationAudit": record.get("Validation Audit", ""),
        "drawingPage": record.get("Drawing Page", ""),
        "specificationPage": record.get("Specification Page", ""),
        "specificationSection": record.get("Specification Section", ""),
        "drawingSheet": record.get("Drawing Sheet", ""),
        "drawingRequirement": record.get("Drawing Requirement", ""),
        "specificationRequirement": record.get("Specification Requirement", ""),
        "drawingSourceText": record.get("Drawing Source Text", ""),
        "specificationSourceText": record.get("Specification Source Text", ""),
        "humanReviewSource": record.get("_humanReview", {}),
        "sourceRecords": record.get("_sourceRecords", []),
        "provenance": provenance,
        "raw": {
            key: value
            for key, value in record.items()
            if key not in {"_sourceOccurrence", "_sourceOccurrenceCount"}
        },
    }


def safe_extract_images(archive_path, destination, manifest):
    delivered = {}
    successful_paths = {
        PurePosixPath(entry.get("image_path", "")).as_posix()
        for entry in manifest.values()
        if entry.get("status") == "ok" and entry.get("image_path")
    }
    expected_names = {PurePosixPath(path).name for path in successful_paths}
    if len(successful_paths) != 500 or len(expected_names) != len(successful_paths):
        raise ValueError(
            "The evidence manifest must contain 500 successful entries with unique image names."
        )
    content_hashes = set()
    with zipfile.ZipFile(archive_path) as archive:
        members = [member for member in archive.infolist() if not member.is_dir()]
        member_names = [PurePosixPath(member.filename).name for member in members]
        if len(members) != 500 or len(set(member_names)) != len(member_names):
            raise ValueError(
                f"Expected 500 uniquely named crop files in {archive_path.name}; found {len(members)}."
            )
        if set(member_names) != expected_names:
            missing = sorted(expected_names - set(member_names))
            extra = sorted(set(member_names) - expected_names)
            raise ValueError(
                f"The crop archive does not match the manifest (missing {missing[:5]}, extra {extra[:5]})."
            )
        validated_members = []
        for member in members:
            path = PurePosixPath(member.filename)
            if (
                path.is_absolute()
                or ".." in path.parts
                or len(path.parts) != 2
                or path.parts[0] != "evidence_crops"
                or path.suffix.lower() not in {".jpg", ".jpeg"}
            ):
                raise ValueError(f"Unexpected crop archive path: {member.filename}")
            contents = archive.read(member)
            if not contents.startswith(b"\xff\xd8") or not contents.endswith(b"\xff\xd9"):
                raise ValueError(f"Crop archive member is not a complete JPEG: {member.filename}")
            normalized = path.as_posix()
            validated_members.append((normalized, path.name, contents))
            content_hashes.add(hashlib.sha256(contents).hexdigest())

        for normalized, filename, contents in validated_members:
            output_path = destination / filename
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_bytes(contents)
            delivered[normalized] = f"/evidence/{output_path.relative_to(destination).as_posix()}"
    return delivered, {
        "archiveFileCount": len(delivered),
        "uniqueImageContentCount": len(content_hashes),
        "duplicateImageContentCount": len(delivered) - len(content_hashes),
    }


def build_apex_review_guide(input_dir, public_dir):
    source_file = "APEX Drawing to Specification Review Matrix.xlsx"
    source_path = input_dir / source_file
    if not source_path.is_file():
        return None

    rows = workbook_rows(source_path, "Review Matrix")
    header_index = next(
        (
            index
            for index, row in enumerate(rows)
            if {"Drawing Division", "Spec Section", "Specification Title"}.issubset(
                {str(value).strip() for value in row}
            )
        ),
        None,
    )
    if header_index is None:
        raise ValueError(f"{source_file} is missing the expected Review Matrix headers.")
    headers = [str(value).strip() for value in rows[header_index]]
    indexes = {header: headers.index(header) for header in (
        "Drawing Division", "Spec Section", "Specification Title"
    )}
    records = []
    current_group = ""
    for row in rows[header_index + 1:]:
        values = row + [""] * (len(headers) - len(row))
        group_value = str(values[indexes["Drawing Division"]]).strip()
        if group_value:
            current_group = group_value
        section = str(values[indexes["Spec Section"]]).strip()
        title = str(values[indexes["Specification Title"]]).strip()
        if section or title:
            if not current_group or not section:
                raise ValueError(
                    f"{source_file} has a section without a drawing group or section value."
                )
            records.append({
                "drawingGroup": current_group,
                "specificationSection": section,
                "specificationTitle": title,
            })
    if not records:
        raise ValueError(f"No review guidance rows were found in {source_file}.")

    payload = {
        "sourceFile": source_file,
        "sourceSheet": "Review Matrix",
        "sourceFingerprint": hashlib.sha256(source_path.read_bytes()).hexdigest(),
        "projectSpecific": True,
        "records": records,
    }
    target = public_dir / "data" / "apex-review-guide.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return payload


def build_specification_version(input_dir, public_dir):
    source_file = "Final_Text_Extraction(1).csv"
    source_path = input_dir / source_file
    if not source_path.is_file():
        return None

    source_bytes = source_path.read_bytes()
    text = source_bytes.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text, newline=""))
    headers = reader.fieldnames or []
    if not headers or len(headers) != len(set(headers)):
        raise ValueError(f"{source_file} has missing or duplicate column names.")
    if any(not header.strip() for header in headers):
        raise ValueError(f"{source_file} contains an empty column name.")
    records = []
    for line_number, row in enumerate(reader, start=2):
        if None in row:
            raise ValueError(f"{source_file} record {line_number} has more fields than its header.")
        if any(value is None for value in row.values()):
            raise ValueError(f"{source_file} record {line_number} has fewer fields than its header.")
        records.append(row)
    if len(records) != 10222:
        raise ValueError(f"Expected 10,222 specification records in {source_file}; found {len(records)}.")
    if "ID" not in headers or len({row.get("ID", "") for row in records}) != len(records):
        raise ValueError(f"{source_file} contains missing or duplicate source IDs.")
    if "Requirement" not in headers:
        raise ValueError(f"{source_file} is missing its Requirement column.")

    script_file = "text_extraction.py"
    script_path = input_dir / script_file
    declared_columns = []
    required_inputs = []
    if script_path.is_file():
        tree = ast.parse(script_path.read_text(encoding="utf-8-sig"))
        for node in tree.body:
            if not isinstance(node, ast.Assign):
                continue
            names = [target.id for target in node.targets if isinstance(target, ast.Name)]
            if "OUTPUT_COLUMNS" in names:
                declared_columns = ast.literal_eval(node.value)
            if set(names) & {"SPECIFICATION_EXTRACTION_CSV", "DRAWING_EXTRACTION_CSV"}:
                value = ast.literal_eval(node.value)
                if isinstance(value, str):
                    required_inputs.append(value)
    expected_inputs = ["automatic_requirements (8).csv", "extracted_blocks.csv"]
    missing_columns = [column for column in declared_columns if column not in headers]
    requirement_empty_count = sum(not (row.get("Requirement") or "").strip() for row in records)
    target = public_dir / "data" / "specification-versions" / source_file
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(source_bytes)

    missing_metadata_columns = [
        column
        for column in ("Drawing Topic / Property", "BID SET Section", "Match Source")
        if column not in headers
    ]
    version = {
        "sourceFile": source_file,
        "contentFingerprint": hashlib.sha256(source_bytes).hexdigest(),
        "recordCount": len(records),
        "candidateCount": 0,
        "findingCount": 0,
        "active": False,
        "recordsAsset": f"specification-versions/{source_file}",
        "headers": headers,
        "emptyFieldCounts": {
            header: sum(not (row.get(header) or "").strip() for row in records)
            for header in headers
        },
        "emptyRequirementCount": requirement_empty_count,
        "missingMetadataColumns": missing_metadata_columns,
        "missingMetadataColumnCounts": {
            column: len(records) for column in missing_metadata_columns
        },
        "scriptDeclaredOutputColumnCount": len(declared_columns),
        "sourceColumnCount": len(headers),
        "scriptOutputColumnsMissingFromSource": missing_columns,
        "scriptRequiredInputs": required_inputs,
        "scriptRequiredInputsAvailableInMatchingRun": False,
        "scriptRejectsEmptyRequirements": True,
        "scriptExecutedAgainstThisFile": False,
        "integrationStatus": "Prepared and validated; inactive pending compatible matching output.",
        "activationRequirements": [
            "Confirm the matching drawing and specification source versions.",
            "Provide compatible matching output with confirmed source versions.",
            "Validate each match link against drawing and specification source evidence.",
        ],
    }
    r30 = next((row for row in records if row.get("ID") == "AUTO-00489"), None)
    if r30:
        version["roofRequirement"] = {
            "ID": r30["ID"],
            "Section": r30.get("Section", ""),
            "PDF Page": r30.get("PDF Page", ""),
            "Requirement": r30.get("Requirement", ""),
        }
    metadata_target = public_dir / "data" / "specification-versions.json"
    metadata_target.write_text(
        json.dumps({"versions": [version]}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return version


def build_v5_dataset(input_dir, drawing_records, source_rows, source_file):
    source_path = input_dir / source_file
    sheets = workbook_sheets(source_path)
    key_findings = sheets["Key Findings"]
    candidate_matches = sheets["Candidate Matches"]
    rejected = sheets["Rejected Candidates"]
    unmatched_drawings = sheets["Unmatched Drawings"]
    unmatched_specs = sheets["Unmatched Specs"]
    unmatched_drawing_rows = sheets["Unmatched Drawing Rows"]
    estimator_review = sheets["Estimator Review"]

    summary = {}
    for row in sheets["Summary"]:
        values = list(row.values())
        if len(values) >= 2:
            summary[str(values[0])] = values[1]

    if len(key_findings) != 386:
        raise ValueError(f"Expected 386 V5 Key Findings, found {len(key_findings)}.")
    if len(candidate_matches) != 1921:
        raise ValueError(f"Expected 1921 V5 Candidate Matches, found {len(candidate_matches)}.")

    source_by_id = {row.get("ID", ""): row for row in source_rows}
    provenance = workbook_provenance(sheets, source_path, source_file, "Key Findings")
    provenance["engineVersion"] = "V5 Retrieval Enhanced"
    specification_source_rows = read_csv(input_dir / "Final_Text_Extraction(1).csv")
    specification_rows_by_id = {}
    for source_row in specification_source_rows:
        specification_rows_by_id.setdefault(source_row.get("ID", ""), []).append(source_row)

    rows = []
    for finding in key_findings:
        drawing_ids = split_ids(finding.get("Drawing ID"))
        specification_ids = split_ids(finding.get("Specification ID"))
        record = {
            "Drawing ID": "; ".join(drawing_ids),
            "Specification ID": "; ".join(specification_ids),
            "Property": finding.get("Property", ""),
            "Drawing Assembly": finding.get("Drawing Assembly", ""),
            "Specification Assembly": finding.get("Specification Assembly", ""),
            "Drawing Material": finding.get("Drawing Material", ""),
            "Specification Material": finding.get("Specification Material", ""),
            "Drawing Value": finding.get("Drawing Values", ""),
            "Specification Value": finding.get("Specification Values", ""),
            "Drawing Comparator": finding.get("Drawing Mode", ""),
            "Specification Comparator": finding.get("Specification Mode", ""),
            "Similarity": finding.get("Retrieval Score", ""),
            "Evidence Score": "",
            "Confidence": "",
            "Decision": finding.get("Automated Decision", ""),
            "Reason": finding.get("Reason", ""),
            "Drawing Page": finding.get("Drawing PDF Page", ""),
            "Specification Page": finding.get("Specification PDF Page", ""),
            "Specification Section": finding.get("Specification Section", ""),
            "Drawing Sheet": finding.get("Drawing Sheet", ""),
            "Drawing Requirement": finding.get("Drawing Clause", ""),
            "Specification Requirement": finding.get("Specification Clause", ""),
            "Drawing Source Text": finding.get("Drawing Original Requirement", ""),
            "Specification Source Text": finding.get("Specification Original Requirement", ""),
            "_sourceRecords": [
                {
                    **source_by_id.get(drawing_id, {"ID": drawing_id}),
                    "evidence": drawing_records.get(drawing_id, {}),
                }
                for drawing_id in drawing_ids
            ],
        }
        normalized = normalize_record("main-engine", "V5 Retrieval Enhanced", record, provenance)
        normalized["drawingIds"] = drawing_ids
        normalized["specificationIds"] = specification_ids
        normalized["comparisonCount"] = len(drawing_ids) * len(specification_ids)
        normalized["sourceRecords"] = record["_sourceRecords"]
        normalized["raw"] = finding
        rows.append(normalized)

    if len(rows) != len(set(row["reviewKey"] for row in rows)):
        raise ValueError("V5 Key Findings contain duplicate review identities.")

    specification_references = [
        (finding, specification_id)
        for finding in key_findings
        for specification_id in split_ids(finding.get("Specification ID"))
    ]
    exact_specification_references = [
        (finding, specification_id)
        for finding, specification_id in specification_references
        if finding.get("Specification Original Requirement", "").strip()
        and finding.get("Specification Section", "").strip()
        and finding.get("Specification PDF Page", "").strip()
        and any(
            finding["Specification Original Requirement"].strip()
            in {
                source_row.get("Requirement", "").strip(),
                source_row.get("Source Text", "").strip(),
            }
            and finding.get("Specification Section", "").strip()
            == source_row.get("Section", "").strip()
            and finding.get("Specification PDF Page", "").strip()
            == source_row.get("PDF Page", "").strip()
            for source_row in specification_rows_by_id.get(specification_id, [])
        )
    ]
    return {
        "dataset": {
            "id": "main-engine",
            "label": "V5 retrieval-enhanced review",
            "version": "V5 Retrieval Enhanced",
            "provenance": provenance,
            "countType": "numerical findings",
            "rows": rows,
        },
        "diagnostics": {
            "v5SourceFile": source_file,
            "v5SheetCounts": {
                "Summary": len(sheets["Summary"]),
                "Key Findings": len(key_findings),
                "Estimator Review": len(estimator_review),
                "Candidate Matches": len(candidate_matches),
                "Rejected Candidates": len(rejected),
                "Unmatched Drawings": len(unmatched_drawings),
                "Unmatched Specs": len(unmatched_specs),
                "Unmatched Drawing Rows": len(unmatched_drawing_rows),
                "Validation": len(sheets["Validation"]),
            },
            "v5Summary": summary,
            "v5SpecificationEvidenceAudit": {
                "sourceFile": "Final_Text_Extraction(1).csv",
                "sourceRecordCount": len(specification_source_rows),
                "referenceCount": len(specification_references),
                "referencesFoundById": sum(
                    bool(specification_rows_by_id.get(specification_id))
                    for _, specification_id in specification_references
                ),
                "exactTextSectionPageMatches": len(exact_specification_references),
                "unverifiedReferenceCount": len(specification_references)
                - len(exact_specification_references),
            },
            "v5CandidateMatches": candidate_matches,
            "v5RejectedCandidates": rejected,
            "v5UnmatchedDrawings": unmatched_drawings,
            "v5UnmatchedSpecs": unmatched_specs,
            "v5UnmatchedDrawingRows": unmatched_drawing_rows,
        },
    }


def build_insulation_dataset(input_dir, drawing_records, source_rows, source_file, dataset_id, version, label):
    sheets = workbook_sheets(input_dir / source_file)
    summaries = sheets["Review Summary"]
    comparisons = sheets.get("All Comparisons", [])
    source_by_id = {row.get("ID", ""): row for row in source_rows}
    provenance = {
        "sourceFile": source_file,
        "sourceSheet": "Review Summary + All Comparisons",
        "engineVersion": version,
        "sourceRunDate": "Not supplied",
        "sourceFileModifiedAt": datetime.fromtimestamp(
            (input_dir / source_file).stat().st_mtime, timezone.utc
        ).isoformat(),
        "metadata": {},
    }
    normalized_rows = []
    for summary in summaries:
        drawing_ids = split_ids(summary.get("Drawing IDs"))
        specification_ids = split_ids(summary.get("Specification IDs"))
        associated = [
            row
            for row in comparisons
            if set(drawing_ids).intersection(split_ids(row.get("Drawing ID")))
            and set(specification_ids).intersection(split_ids(row.get("Specification ID")))
        ]
        record = {
            **summary,
            "Drawing ID": "; ".join(drawing_ids),
            "Specification ID": "; ".join(specification_ids),
            "Drawing Page": summary.get("Drawing Pages", ""),
            "Specification Page": summary.get("Specification Pages", ""),
            "Property": summary.get("Shared Element") or summary.get("Property", ""),
            "Decision": summary.get("Review Status", ""),
            "Reason": summary.get("Explanation") or summary.get("Matching Evidence", ""),
            "Drawing Source Text": "\n\n".join(
                row.get("Drawing Source Text", "") for row in associated if row.get("Drawing Source Text")
            ),
            "Specification Source Text": "\n\n".join(
                row.get("Specification Source Text", "")
                for row in associated
                if row.get("Specification Source Text")
            ),
            "_sourceRecords": [
                {
                    **source_by_id.get(drawing_id, {"ID": drawing_id}),
                    "evidence": drawing_records.get(drawing_id, {}),
                }
                for drawing_id in drawing_ids
            ],
        }
        normalized = normalize_record(dataset_id, version, record, provenance)
        normalized["drawingIds"] = drawing_ids
        normalized["specificationIds"] = specification_ids
        normalized["comparisonCount"] = int(summary.get("Number of Comparisons") or len(associated))
        normalized["sourceRecords"] = record["_sourceRecords"]
        normalized["raw"] = {**summary, "comparisons": associated}
        normalized_rows.append(normalized)
    return {
        "id": dataset_id,
        "label": label,
        "version": version,
        "provenance": provenance,
        "countType": "candidate groups",
        "rows": normalized_rows,
    }


def audit_latest_embedded_crops(input_dir, latest_rows, evidence_rows, delivered_hashes_by_key):
    source_path = input_dir / "automatic_requirements (8).csv"
    evidence_by_key = {
        (row.get("ID", ""), row.get("Entity ID/Tag", "")): row
        for row in evidence_rows
    }
    latest_keys = [
        (row.get("ID", ""), row.get("Entity ID/Tag", ""))
        for row in latest_rows
    ]
    if len(set(latest_keys)) != len(latest_keys):
        raise ValueError("The latest embedded-crop CSV contains duplicate drawing/entity keys.")
    if set(latest_keys) != set(evidence_by_key):
        raise ValueError("The latest embedded-crop CSV does not match the drawing source record keys.")

    unique_hashes = set()
    matched_count = 0
    failed_crop_ids = []
    image_format_counts = {"image/jpeg": 0, "image/png": 0}
    for row in latest_rows:
        key = (row.get("ID", ""), row.get("Entity ID/Tag", ""))
        image_bytes = base64.b64decode(row.get("Crop Image (b64)", ""), validate=True)
        declared_bytes = int(row.get("Crop Bytes") or -1)
        image_mime = row.get("Crop MIME", "").lower()
        if image_mime not in image_format_counts:
            raise ValueError(
                f"Unexpected crop MIME for drawing {key[0]!r}: {row.get('Crop MIME')!r}."
            )
        if len(image_bytes) != declared_bytes:
            raise ValueError(f"Crop byte count does not match for drawing {key[0]!r}.")
        is_jpeg = image_bytes.startswith(b"\xff\xd8") and image_bytes.endswith(b"\xff\xd9")
        is_png = image_bytes.startswith(b"\x89PNG\r\n\x1a\n") and image_bytes.endswith(
            b"\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        if (image_mime == "image/jpeg" and not is_jpeg) or (
            image_mime == "image/png" and not is_png
        ):
            raise ValueError(
                f"Embedded crop is not a complete image matching its MIME for drawing {key[0]!r}."
            )
        image_format_counts[image_mime] += 1

        image_hash = hashlib.sha256(image_bytes).hexdigest()
        unique_hashes.add(image_hash)
        existing_hash = delivered_hashes_by_key.get(key, "")
        evidence = evidence_by_key[key]
        if existing_hash:
            if image_hash != existing_hash:
                raise ValueError(
                    f"Embedded crop hash differs from the delivered image for drawing {key[0]!r}."
                )
            matched_count += 1
        elif evidence.get("imageStatus") == "crop-failed":
            failed_crop_ids.append(key[0])
        else:
            raise ValueError(f"No delivered image hash is available for drawing {key[0]!r}.")

    return {
        "sourceFile": source_path.name,
        "sourceSha256": hashlib.sha256(source_path.read_bytes()).hexdigest(),
        "sourceRecordCount": len(latest_rows),
        "validEmbeddedImageCount": len(latest_rows),
        "imageFormatCounts": image_format_counts,
        "uniqueImageContentCount": len(unique_hashes),
        "matchedDeliveredImageHashCount": matched_count,
        "hashMismatchCount": 0,
        "failedCropCount": len(failed_crop_ids),
        "failedCropIds": failed_crop_ids,
    }


def build_evidence(input_dir, public_dir):
    drawing_rows = read_csv(input_dir / "automatic_requirements (7).csv")
    latest_crop_rows = read_csv(input_dir / "automatic_requirements (8).csv")
    audit_rows = read_csv(input_dir / "crop_audit (1).csv")
    manifest = json.loads((input_dir / "evidence_manifest.json").read_text(encoding="utf-8"))
    audit_by_id = {row.get("ID", ""): row for row in audit_rows if row.get("ID")}
    delivered, archive_stats = safe_extract_images(
        input_dir / "evidence_crops-20261123T215705Z-1-001.zip",
        public_dir / "evidence",
        manifest,
    )

    evidence_rows = []
    records_by_id = {}
    for row in drawing_rows:
        record_id = row.get("ID", "")
        manifest_entry = manifest.get(record_id, {})
        audit = audit_by_id.get(record_id, {})
        crop_path = row.get("Crop Image Path") or manifest_entry.get("image_path", "")
        crop_state = row.get("Crop Status") or manifest_entry.get("status", "")
        normalized_path = PurePosixPath(crop_path).as_posix() if crop_path else ""
        image_url = delivered.get(normalized_path)
        if not image_url and normalized_path:
            target_name = PurePosixPath(normalized_path).name
            candidates = [
                (path, url)
                for path, url in delivered.items()
                if PurePosixPath(path).name == target_name
            ]
            if len(candidates) == 1:
                image_url = candidates[0][1]

        if crop_state == "placeholder_empty_rect" or audit.get("Status") == "placeholder_empty_rect":
            image_status = "crop-failed"
        elif image_url:
            image_status = "available"
        elif normalized_path:
            image_status = "missing-delivered"
        else:
            image_status = "no-reference"
        image_status_reason = (
            "Crop unavailable. The source text is retained; verify against the original drawing PDF."
            if image_status == "crop-failed"
            else ""
        )
        evidence_row = {
            **row,
            "recordIdentity": record_digest(row),
            "manifest": manifest_entry,
            "cropAudit": audit,
            "imageUrl": image_url or "",
            "imageStatus": image_status,
            "imageStatusReason": image_status_reason,
        }
        evidence_rows.append(evidence_row)
        records_by_id.setdefault(record_id, []).append(evidence_row)

    evidence = {}
    for record_id, source_records in records_by_id.items():
        urls = {record.get("imageUrl", "") for record in source_records}
        statuses = {record.get("imageStatus", "") for record in source_records}
        if len(urls) > 1 or len(statuses) > 1:
            evidence[record_id] = {
                "ID": record_id,
                "imageUrl": "",
                "imageStatus": "conflicting-reference",
                "sourceRecords": source_records,
            }
        else:
            evidence[record_id] = {
                **source_records[0],
                "sourceRecords": source_records,
            }

    unique_id_status_counts = {
        status: sum(1 for entry in evidence.values() if entry.get("imageStatus") == status)
        for status in sorted({entry.get("imageStatus", "") for entry in evidence.values()})
    }
    candidate_row_status_counts = {
        status: sum(1 for entry in evidence_rows if entry.get("imageStatus") == status)
        for status in sorted({entry.get("imageStatus", "") for entry in evidence_rows})
    }
    delivered_hashes_by_key = {}
    for record in evidence_rows:
        image_url = record.get("imageUrl", "")
        image_path = public_dir / image_url.lstrip("/")
        image_hash = (
            hashlib.sha256(image_path.read_bytes()).hexdigest()
            if image_url and image_path.is_file()
            else ""
        )
        delivered_hashes_by_key[(record.get("ID", ""), record.get("Entity ID/Tag", ""))] = image_hash
    latest_embedded_crop_audit = audit_latest_embedded_crops(
        input_dir,
        latest_crop_rows,
        evidence_rows,
        delivered_hashes_by_key,
    )
    output = {
        "sourceFile": "automatic_requirements (7).csv",
        "rowCount": len(drawing_rows),
        "candidateRowCount": len(drawing_rows),
        "uniqueIdCount": len(evidence),
        "manifestRecordCount": len(manifest),
        "cropAuditSourceFileRecordCount": len(audit_rows),
        "cropAuditRecordCount": len(evidence_rows),
        "manifestStatusCounts": {
            status: sum(1 for entry in manifest.values() if entry.get("status") == status)
            for status in sorted({entry.get("status", "") for entry in manifest.values()})
        },
        **archive_stats,
        "archiveImageCount": archive_stats["archiveFileCount"],
        "imageStatusCounts": unique_id_status_counts,
        "uniqueIdImageStatusCounts": unique_id_status_counts,
        "candidateRowImageStatusCounts": candidate_row_status_counts,
        "latestEmbeddedCropAudit": latest_embedded_crop_audit,
        "records": evidence_rows,
        "byId": evidence,
    }
    (public_dir / "data").mkdir(parents=True, exist_ok=True)
    (public_dir / "data" / "drawing-evidence.json").write_text(
        json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    report_path = public_dir.parent / "reports" / "crop-delivery-audit.csv"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    with report_path.open("w", encoding="utf-8", newline="") as report_file:
        fieldnames = [
            "Candidate Row", "Status", "Drawing ID", "Entity ID/Tag", "Sheet", "PDF Page",
            "Expected Filename", "Expected Path", "Manifest Status", "Delivered Image URL",
            "Unique Image Content SHA-256",
        ]
        writer = csv.DictWriter(report_file, fieldnames=fieldnames)
        writer.writeheader()
        for index, record in enumerate(evidence_rows, start=1):
            manifest_entry = record.get("manifest", {})
            path = PurePosixPath(record.get("Crop Image Path") or manifest_entry.get("image_path", ""))
            image_url = record.get("imageUrl", "")
            image_hash = delivered_hashes_by_key.get(
                (record.get("ID", ""), record.get("Entity ID/Tag", "")), ""
            )
            writer.writerow({
                "Candidate Row": index,
                "Status": record.get("imageStatus", ""),
                "Drawing ID": record.get("ID", ""),
                "Entity ID/Tag": record.get("Entity ID/Tag", ""),
                "Sheet": record.get("Drawing Sheet", ""),
                "PDF Page": record.get("PDF Page", ""),
                "Expected Filename": path.name,
                "Expected Path": path.as_posix(),
                "Manifest Status": manifest_entry.get("status", ""),
                "Delivered Image URL": image_url,
                "Unique Image Content SHA-256": image_hash,
            })
    summary_path = report_path.with_name("crop-delivery-audit-summary.json")
    summary_path.write_text(
        json.dumps({
            "archiveFileCount": output["archiveFileCount"],
            "uniqueImageContentCount": output["uniqueImageContentCount"],
            "duplicateImageContentCount": output["duplicateImageContentCount"],
            "candidateRowCount": output["candidateRowCount"],
            "uniqueIdCount": output["uniqueIdCount"],
            "manifestRecordCount": output["manifestRecordCount"],
            "manifestStatusCounts": output["manifestStatusCounts"],
            "candidateRowImageStatusCounts": output["candidateRowImageStatusCounts"],
            "uniqueIdImageStatusCounts": output["uniqueIdImageStatusCounts"],
        }, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return output


def build_coverage(input_dir, public_dir):
    coverage_path = input_dir / "coverage_report (6).csv"
    if not coverage_path.is_file():
        return []
    records = read_csv(coverage_path)
    target = public_dir / "data" / "coverage-report.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return records


def main():
    parser = argparse.ArgumentParser(description="Prepare the supplied Team 5 review data.")
    parser.add_argument("--input-dir", type=Path, default=Path("team-inputs"))
    parser.add_argument("--public-dir", type=Path, default=Path("public"))
    args = parser.parse_args()
    input_dir = args.input_dir.resolve()
    public_dir = args.public_dir.resolve()
    for required in (
        "RO_Final_Engine_Results.xlsx",
        "RO_Construction_V5_Final.xlsx",
        "RO_Construction_V3_9_Simplified_20261110_012128.xlsx",
        "automatic_requirements (7).csv",
        "automatic_requirements (8).csv",
        "crop_audit (1).csv",
        "evidence_manifest.json",
        "evidence_crops-20261123T215705Z-1-001.zip",
        "APEX Drawing to Specification Review Matrix.xlsx",
        "Final_Text_Extraction(1).csv",
        "text_extraction.py",
    ):
        if not (input_dir / required).is_file():
            raise FileNotFoundError(f"Required team input is missing: {input_dir / required}")

    engine_file = "RO_Final_Engine_Results.xlsx"
    build_coverage(input_dir, public_dir)
    review_guide = build_apex_review_guide(input_dir, public_dir)
    specification_version = build_specification_version(input_dir, public_dir)
    engine_sheets = workbook_sheets(input_dir / engine_file)
    candidates = engine_sheets["Candidate Decisions"]
    if len(candidates) != 157:
        raise ValueError(f"Expected 157 Candidate Decisions, found {len(candidates)}.")
    decisions = {row.get("Decision", "") for row in candidates}
    if decisions != {"INSUFFICIENT_EVIDENCE"}:
        raise ValueError(f"Unexpected Candidate Decisions labels: {sorted(decisions)}")
    engine_provenance = workbook_provenance(
        engine_sheets, input_dir / engine_file, engine_file, "Candidate Decisions"
    )
    identified_candidates, duplicate_source_rows = identify_exact_occurrences(candidates)
    engine_version = engine_provenance["engineVersion"]
    if engine_version == "Not supplied":
        raise ValueError("The engine version is missing from the workbook metadata.")
    datasets = [
        {
            "id": "main-engine",
            "label": "Main engine review",
            "version": engine_version,
            "provenance": engine_provenance,
            "countType": "candidate pairs",
            "rows": [
                normalize_record("main-engine", engine_version, row, engine_provenance)
                for row in identified_candidates
            ],
        }
    ]

    roof_file = "RO_Construction_V3_9_Simplified_20261110_012128.xlsx"
    roof_sheets = workbook_sheets(input_dir / roof_file)
    findings = roof_sheets["Key Findings"]
    human_reviews = roof_sheets["Human Review"]
    reviews_by_finding = {row.get("Finding", ""): row for row in human_reviews}
    if len(reviews_by_finding) != len(human_reviews):
        raise ValueError("Human Review contains duplicate Finding keys; refusing ambiguous joins.")
    evidence_data = build_evidence(input_dir, public_dir)
    drawing_records = evidence_data["byId"]
    source_rows = read_csv(input_dir / "automatic_requirements (7).csv")
    source_by_id = {row.get("ID", ""): row for row in source_rows}
    v5 = build_v5_dataset(
        input_dir,
        drawing_records,
        source_rows,
        "RO_Construction_V5_Final.xlsx",
    )
    datasets[0] = v5["dataset"]

    grouped = {}
    for finding in findings:
        finding_id = finding.get("Finding", "")
        if not finding_id or finding_id not in reviews_by_finding:
            raise ValueError(f"Key Findings row {finding_id!r} has no Human Review match.")
        group = grouped.setdefault(
            finding_id,
            {"finding": finding_id, "rows": [], "humanReview": reviews_by_finding[finding_id]},
        )
        group["rows"].append(finding)

    roof_provenance = {
        "sourceFile": roof_file,
        "sourceSheet": "Key Findings + Human Review",
        "engineVersion": "V3.9 Simplified",
        "sourceRunDate": "Not supplied",
        "sourceFilenameTimestamp": "2026-11-10 01:21:28",
        "sourceFileModifiedAt": datetime.fromtimestamp(
            (input_dir / roof_file).stat().st_mtime, timezone.utc
        ).isoformat(),
        "metadata": {},
    }
    roof_rows = []
    for finding_id, group in grouped.items():
        records = group["rows"]
        drawing_ids = list(dict.fromkeys(
            item for record in records for item in split_ids(record.get("Drawing ID"))
        ))
        spec_ids = list(dict.fromkeys(
            item for record in records for item in split_ids(record.get("Specification ID"))
        ))
        primary = dict(records[0])
        for key in ("Drawing ID", "Specification ID"):
            primary[key] = "; ".join(
                dict.fromkeys(item for record in records for item in split_ids(record.get(key)))
            )
        primary["Property"] = primary.get("Property", "")
        primary["_humanReview"] = group["humanReview"]
        primary["_sourceRecords"] = [
            {
                **source_by_id.get(drawing_id, {"ID": drawing_id}),
                "evidence": drawing_records.get(drawing_id, {}),
            }
            for drawing_id in drawing_ids
        ]
        primary["Finding"] = finding_id
        primary["_comparisonCount"] = len(drawing_ids) * len(spec_ids)
        normalized = normalize_record("roof-simplified", "V3.9", primary, roof_provenance)
        normalized["drawingIds"] = drawing_ids
        normalized["specificationIds"] = spec_ids
        normalized["comparisonCount"] = len(drawing_ids) * len(spec_ids)
        normalized["sourceRecords"] = primary["_sourceRecords"]
        normalized["humanReviewSource"] = group["humanReview"]
        normalized["assessment"] = "; ".join(
            dict.fromkeys(record.get("System Assessment", "") for record in records if record.get("System Assessment"))
        )
        normalized["reason"] = "; ".join(
            dict.fromkeys(record.get("Reason", "") for record in records if record.get("Reason"))
        )
        normalized["raw"] = {"Finding": finding_id, "comparisons": records}
        roof_rows.append(normalized)
    if len(roof_rows) != len(set(row["sourceIdentity"] for row in roof_rows)):
        raise ValueError("Simplified findings did not group to unique Finding IDs.")
    datasets.append(
        {
            "id": "roof-simplified",
            "label": "Simplified roof review",
            "version": "V3.9",
            "provenance": roof_provenance,
            "countType": "grouped findings",
            "rows": roof_rows,
        }
    )

    for filename, dataset_id, version, label in (
        (
            "RO_Construction_Insulation_V3_3_Review.xlsx",
            "insulation-v3-3",
            "V3.3 Review",
            "Earlier insulation review · V3.3",
        ),
        (
            "RO_Construction_Insulation_Matching_V3_2.xlsx",
            "insulation-v3-2",
            "V3.2 Matching",
            "Earlier insulation matching · V3.2",
        ),
    ):
        if (input_dir / filename).is_file():
            datasets.append(
                build_insulation_dataset(
                    input_dir, drawing_records, source_rows, filename, dataset_id, version, label
                )
            )

    for dataset in datasets:
        keys = [row["reviewKey"] for row in dataset["rows"]]
        if len(keys) != len(set(keys)):
            raise ValueError(f"{dataset['id']} contains records without unique stable review keys.")

    payload = {
        "schemaVersion": 1,
        "preparedAt": datetime.now(timezone.utc).isoformat(),
        "datasets": datasets,
        "diagnostics": {
            **v5["diagnostics"],
            "candidateDecisions": len(candidates),
            "duplicateSourceRows": duplicate_source_rows,
            "candidateDecisionLabels": {label: sum(row.get("Decision") == label for row in candidates) for label in sorted(decisions)},
            "simplifiedFindingCount": len(roof_rows),
            "simplifiedComparisonCount": sum(row["comparisonCount"] for row in roof_rows),
            "drawingRecordCount": evidence_data["rowCount"],
            "uniqueDrawingSourceIds": evidence_data["uniqueIdCount"],
            "candidateDrawingRows": evidence_data["candidateRowCount"],
            "manifestRecordCount": evidence_data["manifestRecordCount"],
            "archiveImageCount": evidence_data["archiveImageCount"],
            "uniqueImageContentCount": evidence_data["uniqueImageContentCount"],
            "candidateRowImageStatusCounts": evidence_data["candidateRowImageStatusCounts"],
            "reviewGuideRecordCount": len(review_guide["records"]),
            "reviewGuideSource": review_guide["sourceFile"],
            "specificationVersion": specification_version,
        },
    }
    existing_dataset_path = public_dir / "data" / "review-datasets.json"
    if existing_dataset_path.is_file():
        existing_payload = json.loads(existing_dataset_path.read_text(encoding="utf-8"))
        existing_rows_by_key = {}
        for dataset in existing_payload.get("datasets", []):
            for row in dataset.get("rows", []):
                existing_rows_by_key[row.get("reviewKey", "")] = row
        new_rows_by_key = {
            row["reviewKey"]: row
            for dataset in datasets
            for row in dataset["rows"]
        }
        refreshed_source_references = 0
        for review_key in existing_rows_by_key.keys() & new_rows_by_key.keys():
            old_sources = {
                source.get("ID", ""): source.get("evidence")
                for source in existing_rows_by_key[review_key].get("sourceRecords", [])
            }
            refreshed_source_references += sum(
                old_sources.get(source.get("ID", "")) != source.get("evidence")
                for source in new_rows_by_key[review_key].get("sourceRecords", [])
            )
        payload["diagnostics"]["preservedReviewKeyCount"] = len(
            existing_rows_by_key.keys() & new_rows_by_key.keys()
        )
        payload["diagnostics"]["refreshedEvidenceReferenceCount"] = refreshed_source_references
    (public_dir / "data").mkdir(parents=True, exist_ok=True)
    (public_dir / "data" / "review-datasets.json").write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    detailed_diagnostics = {
        key: value
        for key, value in payload["diagnostics"].items()
        if key not in {
            "v5CandidateMatches",
            "v5RejectedCandidates",
            "v5UnmatchedDrawings",
            "v5UnmatchedSpecs",
            "v5UnmatchedDrawingRows",
        }
    }
    print(json.dumps(detailed_diagnostics, indent=2))


if __name__ == "__main__":
    main()
