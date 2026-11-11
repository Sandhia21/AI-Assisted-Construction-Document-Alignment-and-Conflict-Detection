import argparse
import csv
import hashlib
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
            if "date" in key.lower() and ("run" in key.lower() or "source" in key.lower()) and value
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


def safe_extract_images(archive_path, destination):
    delivered = {}
    with zipfile.ZipFile(archive_path) as archive:
        for member in archive.infolist():
            path = PurePosixPath(member.filename)
            if member.is_dir() or path.is_absolute() or ".." in path.parts:
                continue
            if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            try:
                contents = archive.read(member)
            except (KeyError, OSError, zipfile.BadZipFile):
                continue
            normalized = path.as_posix()
            output_path = destination.joinpath(*path.parts[1:]) if path.parts[0] == "evidence_crops" else destination.joinpath(*path.parts)
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_bytes(contents)
            delivered[normalized] = f"/evidence/{output_path.relative_to(destination).as_posix()}"
    return delivered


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


def build_evidence(input_dir, public_dir):
    drawing_rows = read_csv(input_dir / "automatic_requirements (7).csv")
    audit_rows = read_csv(input_dir / "crop_audit (1).csv")
    manifest = json.loads((input_dir / "evidence_manifest.json").read_text(encoding="utf-8"))
    audit_by_id = {row.get("ID", ""): row for row in audit_rows if row.get("ID")}
    delivered = safe_extract_images(
        input_dir / "evidence_crops-20261110T165003Z-1-001.zip",
        public_dir / "evidence",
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
        evidence_row = {
            **row,
            "recordIdentity": record_digest(row),
            "manifest": manifest_entry,
            "cropAudit": audit,
            "imageUrl": image_url or "",
            "imageStatus": image_status,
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

    output = {
        "sourceFile": "automatic_requirements (7).csv",
        "rowCount": len(drawing_rows),
        "uniqueIdCount": len(evidence),
        "manifestRecordCount": len(manifest),
        "cropAuditRecordCount": len(audit_rows),
        "manifestStatusCounts": {
            status: sum(1 for entry in manifest.values() if entry.get("status") == status)
            for status in sorted({entry.get("status", "") for entry in manifest.values()})
        },
        "archiveImageCount": len(delivered),
        "imageStatusCounts": {
            status: sum(1 for entry in evidence.values() if entry.get("imageStatus") == status)
            for status in sorted({entry.get("imageStatus", "") for entry in evidence.values()})
        },
        "records": evidence_rows,
        "byId": evidence,
    }
    (public_dir / "data").mkdir(parents=True, exist_ok=True)
    (public_dir / "data" / "drawing-evidence.json").write_text(
        json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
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
        "RO_Construction_V3_9_Simplified_20261110_012128.xlsx",
        "automatic_requirements (7).csv",
        "crop_audit (1).csv",
        "evidence_manifest.json",
        "evidence_crops-20261110T165003Z-1-001.zip",
    ):
        if not (input_dir / required).is_file():
            raise FileNotFoundError(f"Required team input is missing: {input_dir / required}")

    engine_file = "RO_Final_Engine_Results.xlsx"
    build_coverage(input_dir, public_dir)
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
            "candidateDecisions": len(candidates),
            "duplicateSourceRows": duplicate_source_rows,
            "candidateDecisionLabels": {label: sum(row.get("Decision") == label for row in candidates) for label in sorted(decisions)},
            "simplifiedFindingCount": len(roof_rows),
            "simplifiedComparisonCount": sum(row["comparisonCount"] for row in roof_rows),
            "drawingRecordCount": evidence_data["rowCount"],
            "uniqueDrawingSourceIds": evidence_data["uniqueIdCount"],
            "manifestRecordCount": evidence_data["manifestRecordCount"],
            "archiveImageCount": evidence_data["archiveImageCount"],
        },
    }
    (public_dir / "data").mkdir(parents=True, exist_ok=True)
    (public_dir / "data" / "review-datasets.json").write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(json.dumps(payload["diagnostics"], indent=2))


if __name__ == "__main__":
    main()
