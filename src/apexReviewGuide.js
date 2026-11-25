function groupCode(label) {
  return String(label ?? "").split(/\s+-\s+/, 1)[0].trim().toUpperCase();
}

export function normalizeSectionReference(value) {
  const text = String(value ?? "")
    .trim()
    .replace(/^(?:SPECIFICATION\s+)?SECTION\s+/i, "")
    .replace(/\s+/g, " ");
  const division = text.match(/^DIVISION\s+(\d{1,2})$/i);
  if (division) return { type: "division", code: division[1].padStart(2, "0") };

  const grouped = text.match(/^(\d{2})[\s-]*(\d{2})[\s-]*(\d{2})(?:\s*\.\s*(\d{1,2}))?$/);
  const pair = text.match(/^(\d{2})[\s-]*(\d{4})(?:\s*\.\s*(\d{1,2}))?$/);
  const compact = text.match(/^(\d{6})(?:\s*\.\s*(\d{1,2}))?$/);
  const match = grouped ?? pair ?? compact;
  if (!match) return null;

  const code = grouped
    ? `${match[1]}${match[2]}${match[3]}`
    : pair
      ? `${match[1]}${match[2]}`
      : match[1];
  const suffix = grouped ? match[4] : pair ? match[3] : match[2];
  return { type: "section", code, suffix: suffix ?? "" };
}

function drawingGroupCodeFromSheet(value) {
  const sheet = String(value ?? "").toUpperCase().replace(/\s+/g, "");
  if (/^(?:AD|AS)\d/.test(sheet)) return "AD/AS";
  if (/^ES\d/.test(sheet)) return "ES";
  if (/^(?:L-?R|R)\d/.test(sheet)) return "R";
  if (/^L-?L\d/.test(sheet)) return "L";
  if (/^G\d/.test(sheet)) return "G";
  if (/^C\d/.test(sheet)) return "C";
  if (/^(?:SB|SW)\d/.test(sheet)) return "SB";
  if (/^FP\d/.test(sheet)) return "FP";
  if (/^P\d/.test(sheet)) return "P";
  if (/^M\d/.test(sheet)) return "M";
  if (/^E(?:\d|P\d)/.test(sheet)) return "E";
  if (/^(?:TA|TI)\d/.test(sheet)) return "T";
  if (/^A\d/.test(sheet)) return "A";
  return "";
}

function sourceRowsForDrawing(row, id, drawingRecords) {
  const rows = [];
  for (const source of row?.sourceRecords ?? []) {
    if (source.ID !== id) continue;
    if (source["Drawing Sheet"]) rows.push(source);
    const nested = source.evidence;
    if (nested?.sourceRecords?.length) rows.push(...nested.sourceRecords);
    else if (nested?.["Drawing Sheet"]) rows.push(nested);
  }
  const evidence = drawingRecords?.[id];
  if (evidence?.sourceRecords?.length) rows.push(...evidence.sourceRecords);
  else if (evidence?.["Drawing Sheet"]) rows.push(evidence);
  return rows;
}

export function inferDrawingGroup(row, drawingRecords = {}, guide = {}) {
  const ids = row?.drawingIds ?? [];
  if (!ids.length) return null;

  const codes = new Set();
  for (const id of ids) {
    const sourceRows = sourceRowsForDrawing(row, id, drawingRecords);
    const sheets = [...new Set(sourceRows.map((source) => String(source["Drawing Sheet"] ?? "").trim()).filter(Boolean))];
    if (!sheets.length && ids.length === 1 && row?.drawingSheet) {
      sheets.push(String(row.drawingSheet).trim());
    }
    if (!sheets.length) return null;
    for (const sheet of sheets) {
      const code = drawingGroupCodeFromSheet(sheet);
      if (!code) return null;
      codes.add(code);
    }
  }
  if (codes.size !== 1) return null;
  const code = [...codes][0];
  return (guide.records ?? []).find((record) => groupCode(record.drawingGroup) === code)?.drawingGroup ?? null;
}

function sectionIsListed(current, guideSection) {
  const listed = normalizeSectionReference(guideSection);
  if (!listed) return false;
  if (listed.type === "division") {
    return current.type === "section" && current.code.startsWith(listed.code);
  }
  return current.type === "section" &&
    current.code === listed.code &&
    current.suffix === listed.suffix;
}

export function getApexReviewGuidance(row, drawingRecords = {}, guide = {}) {
  const drawingGroup = inferDrawingGroup(row, drawingRecords, guide);
  const groupRecords = drawingGroup
    ? (guide.records ?? []).filter((record) => record.drawingGroup === drawingGroup)
    : [];
  const currentSection = normalizeSectionReference(row?.specificationSection);
  let status = "unable";

  if (drawingGroup && currentSection) {
    const listed = groupRecords.some((record) =>
      sectionIsListed(currentSection, record.specificationSection),
    );
    if (listed) {
      status = "listed";
    } else if (groupRecords.some((record) => {
      const reference = normalizeSectionReference(record.specificationSection);
      if (reference?.type !== "section") return false;
      if (currentSection.type === "division") {
        return reference.code.startsWith(currentSection.code);
      }
      return !currentSection.suffix &&
        Boolean(reference.suffix) &&
        reference.code === currentSection.code;
    })) {
      status = "unable";
    } else {
      status = "not-listed";
    }
  }

  const labels = {
    listed: "Listed in the APEX review guide.",
    "not-listed": "Not listed in the APEX review guide.",
    unable: "Unable to determine from available metadata.",
  };
  const relevantSections = [];
  const seen = new Set();
  for (const record of groupRecords) {
    const key = `${record.specificationSection}\u0000${record.specificationTitle}`;
    if (seen.has(key)) continue;
    seen.add(key);
    relevantSections.push({
      section: record.specificationSection,
      title: record.specificationTitle,
    });
  }

  return {
    drawingGroup,
    relevantSections,
    sectionStatus: status,
    sectionLabel: labels[status],
    currentSection: row?.specificationSection ?? "",
    sourceFile: guide.sourceFile ?? "",
    sourceSheet: guide.sourceSheet ?? "",
    note: "Project-specific guidance only; it does not determine specification applicability or a conflict.",
  };
}
