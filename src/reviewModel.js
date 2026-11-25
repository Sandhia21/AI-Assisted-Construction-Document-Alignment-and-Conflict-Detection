export const REVIEW_BACKUP_VERSION = 1;

const REQUIRED_LABEL_VALUES = new Set(["YES", "NO", "UNCERTAIN"]);
const DECISION_VALUES = new Set(["confirmed", "not-conflict", "duplicate", "clarification"]);
const MACHINE_REASON_LABELS = {
  ASSEMBLY_NOT_ESTABLISHED: "Assembly not established",
  MATERIAL_NOT_ESTABLISHED: "Material not established",
  MULTIPLE_ASSEMBLIES: "Multiple assemblies",
  MULTIPLE_OR_MISSING_VALUES: "Multiple or missing values",
  SPEC_CONSTRAINT_UNRESOLVED: "Specification constraint unresolved",
};

export function formatMachineReason(reason) {
  return String(reason ?? "")
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => MACHINE_REASON_LABELS[item] ?? item)
    .join("; ");
}

export function formatMachineAssessment(assessment) {
  const value = String(assessment ?? "").trim();
  return value === "INSUFFICIENT_EVIDENCE" ? "No actionable assessment" : value;
}

function compactEvidence(value, limit = 62) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

function inferItemProperty(row) {
  const drawing = String(row?.drawingRequirement ?? "");
  const specification = String(row?.specificationRequirement ?? "");
  const evidence = `${drawing} ${specification}`;
  if (/\bR\s*-\s*\d+(?:\.\d+)?/i.test(evidence) && /\b(?:roof|insulation)\b/i.test(evidence)) {
    return "roof insulation R-value";
  }
  if (/\bfence\b.{0,50}\b(?:height|high)\b|\b(?:height|high)\b.{0,50}\bfence\b/i.test(evidence)) {
    return "fence height";
  }
  if (/\bgate\b.{0,50}\b(?:height|high)\b|\b(?:height|high)\b.{0,50}\bgate\b/i.test(evidence)) {
    return "gate height";
  }
  if (/\bpost\b.{0,35}\b(?:diameter|size|width|depth|dimension)\b|\b(?:diameter|size|width|depth|dimension)\b.{0,35}\bpost\b/i.test(evidence)) {
    return "post dimensions";
  }
  if (/\bgate\b.{0,35}\bwidth\b|\bwidth\b.{0,35}\bgate\b/i.test(evidence)) {
    return "gate width";
  }
  if (/\bfence\b.{0,35}\bwidth\b|\bwidth\b.{0,35}\bfence\b/i.test(evidence)) {
    return "fence width";
  }
  if (/\bwire\b.{0,35}\bdiameter\b|\bdiameter\b.{0,35}\bwire\b/i.test(evidence)) {
    return "wire diameter";
  }
  if (/\bwire\b.{0,35}\bgauge\b|\bgauge\b.{0,35}\bwire\b/i.test(evidence)) {
    return "wire gauge";
  }
  const supplied = String(row?.property ?? "").replace(/\s+/g, " ").trim();
  return supplied && !/^length$/i.test(supplied) ? supplied : "";
}

export function getItemDescription(row) {
  const supplied = compactEvidence(row?.raw?.["Item Description"] ?? row?.itemDescription, 120);
  if (supplied) return supplied;

  const property = inferItemProperty(row);
  const drawing = compactEvidence(row?.drawingRequirement);
  const specification = compactEvidence(row?.specificationRequirement);
  if (!property) {
    return "Comparison needs clarification; property or assembly information is insufficient.";
  }
  if (!drawing || !specification) {
    const missing = !drawing && !specification
      ? "drawing and specification"
      : !drawing
        ? "drawing"
        : "specification";
    return `Compare ${property} requirements; ${missing} evidence is unavailable.`;
  }
  return `Compare ${property} requirements. Drawing: ${drawing}; specification: ${specification}`;
}

const MEASUREMENT_PATTERN =
  /\bR\s*-\s*(\d+(?:\.\d+)?)|(\d+(?:\s+\d+\/\d+|\/\d+|\.\d+)?)\s*(inches?|inch|in\b|ft\b|feet|foot|mm\b|cm\b|meters?|m\b|["′'″])?/gi;

function parseNumber(value) {
  const text = String(value ?? "").trim();
  const mixed = text.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = text.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  return Number(text);
}

function measurementProperty(context, isRValue) {
  if (isRValue) return "r-value";
  const text = context.toLowerCase();
  if (/\bwire\b.{0,35}\bdiameter\b|\bdiameter\b.{0,35}\bwire\b/.test(text)) return "wire-diameter";
  if (/\bwire\b.{0,35}\bgauge\b|\bgauge\b.{0,35}\bwire\b/.test(text)) return "wire-gauge";
  if (/\bgate\b.{0,35}\b(?:height|high)\b|\b(?:height|high)\b.{0,35}\bgate\b/.test(text)) return "gate-height";
  if (/\bfence\b.{0,35}\b(?:height|high)\b|\b(?:height|high)\b.{0,35}\bfence\b/.test(text)) return "fence-height";
  if (/\bpost\b.{0,35}\bdiameter\b|\bdiameter\b.{0,35}\bpost\b/.test(text)) return "post-diameter";
  if (/\bpost\b.{0,35}\bwidth\b|\bwidth\b.{0,35}\bpost\b/.test(text)) return "post-width";
  if (/\bpost\b.{0,35}\bdepth\b|\bdepth\b.{0,35}\bpost\b/.test(text)) return "post-depth";
  if (/\bgate\b.{0,35}\bwidth\b|\bwidth\b.{0,35}\bgate\b/.test(text)) return "gate-width";
  if (/\bfence\b.{0,35}\bwidth\b|\bwidth\b.{0,35}\bfence\b/.test(text)) return "fence-width";
  if (/\bwidth\b/.test(text)) return "width";
  if (/\b(?:height|high)\b/.test(text)) return "height";
  if (/\bthickness\b/.test(text)) return "thickness";
  if (/\bdiameter\b/.test(text)) return "diameter";
  if (/\bgauge\b/.test(text)) return "gauge";
  if (/\blength\b/.test(text)) return "length";
  return "";
}

function lengthInches(value, unit) {
  const normalized = String(unit ?? "").toLowerCase();
  if (!normalized) return null;
  if (["in", "inch", "inches", '"', "″"].includes(normalized)) return value;
  if (["ft", "foot", "feet", "'", "′"].includes(normalized)) return value * 12;
  if (normalized === "mm") return value / 25.4;
  if (normalized === "cm") return value / 2.54;
  if (["m", "meter", "meters"].includes(normalized)) return value * 39.37007874015748;
  return null;
}

function getMeasurements(text) {
  const source = String(text ?? "");
  const measurements = [];
  for (const match of source.matchAll(MEASUREMENT_PATTERN)) {
    const isRValue = Boolean(match[1]);
    const rawValue = match[1] ?? match[2];
    const rawUnit = match[3] ?? "";
    const start = match.index ?? 0;
    const context = source.slice(Math.max(0, start - 42), Math.min(source.length, start + match[0].length + 42));
    const qualifier = context.match(/\b(minimum|min\.?|at least|not less than|maximum|max\.?|no more than|not exceeding)\b/i)?.[0] ?? "";
    const numericValue = parseNumber(rawValue);
    if (!Number.isFinite(numericValue)) continue;
    measurements.push({
      property: measurementProperty(context, isRValue),
      value: numericValue,
      unit: rawUnit,
      inches: isRValue ? null : lengthInches(numericValue, rawUnit),
      qualifier,
      raw: match[0].trim(),
    });
  }
  return measurements.filter((measurement) => measurement.property);
}

function propertyLabel(property) {
  return property.replaceAll("-", " ");
}

export function getComparisonScreening(row) {
  const drawing = getMeasurements(row?.drawingRequirement);
  const specification = getMeasurements(row?.specificationRequirement);
  const drawingProperties = new Set(drawing.map((measurement) => measurement.property));
  const specificationProperties = new Set(specification.map((measurement) => measurement.property));
  if (
    drawing.length !== 1 ||
    specification.length !== 1 ||
    drawingProperties.size !== 1 ||
    specificationProperties.size !== 1 ||
    drawing[0].property !== specification[0].property ||
    drawing[0].property === "length"
  ) {
    return {
      status: "alignment-needs-clarification",
      message: "Property or assembly alignment needs clarification.",
    };
  }

  const [drawingMeasurement] = drawing;
  const [specificationMeasurement] = specification;
  if (
    drawingMeasurement.property !== "r-value" &&
    (drawingMeasurement.inches === null || specificationMeasurement.inches === null)
  ) {
    return {
      status: "alignment-needs-clarification",
      message: "Property terms are present, but the units cannot be safely normalized.",
    };
  }

  const sameValue =
    drawingMeasurement.property === "r-value"
      ? drawingMeasurement.value === specificationMeasurement.value
      : Math.abs(drawingMeasurement.inches - specificationMeasurement.inches) < 0.0001;
  const valueText = sameValue
    ? "Measurements normalize to the same value"
    : "Measurements differ";
  const describeMeasurement = (measurement) =>
    `${measurement.raw}${measurement.qualifier ? ` (${measurement.qualifier})` : ""}`;
  return {
    status: "comparable-measurements-needs-review",
    message: `${valueText} for ${propertyLabel(drawingMeasurement.property)}. Drawing: ${describeMeasurement(drawingMeasurement)}; specification: ${describeMeasurement(specificationMeasurement)}. Applicability, assembly scope, and conflict still need human review.`,
  };
}

export function getCoverageValue(record, field, sourceHeaders = Object.keys(record ?? {})) {
  if (!sourceHeaders.includes(field)) return "Source field not supplied";
  const value = record?.[field];
  if (value == null || (typeof value === "string" && value.trim() === "")) {
    if (field === "Quality Flags") return "No flags reported.";
    if (field === "Top Entity Types") return "No entities detected.";
    return "Unavailable in source data";
  }
  return String(value);
}

const DRAWING_UNUSED_FIELDS = new Set([
  "Specification Date",
  "Section",
  "Part",
  "Subsection",
  "Level A",
  "Level 1",
  "Level 2",
  "Level 3",
]);

export function getDrawingSourceFieldValue(record, field) {
  const value = record?.[field];
  if (
    DRAWING_UNUSED_FIELDS.has(field) &&
    (value == null || (typeof value === "string" && value.trim() === ""))
  ) {
    return "Not used for drawing records.";
  }
  return value ?? "";
}

export function getAdditionalSourceFields(row) {
  const source = row?.raw;
  if (!source || typeof source !== "object" || Array.isArray(source)) return [];

  const displayedFields = new Set([
    "Finding",
    "Drawing ID",
    "Specification ID",
    "Drawing Page",
    "Specification Page",
    "Specification Section",
    "Drawing Sheet",
    "Specification Name",
    "Property",
    "Drawing Assembly",
    "Specification Assembly",
    "Drawing Material",
    "Specification Material",
    "Drawing Value",
    "Specification Value",
    "Drawing Comparator",
    "Specification Comparator",
    "Drawing Requirement",
    "Specification Requirement",
    "Drawing Source Text",
    "Specification Source Text",
    "Similarity",
    "Evidence Score",
    "Confidence",
    "Decision",
    "System Assessment",
    "Reason",
    "Validation Audit",
  ]);

  return Object.entries(source)
    .filter(([label, value]) => {
      if (label.startsWith("_") || displayedFields.has(label)) return false;
      if (!["string", "number", "boolean"].includes(typeof value)) return false;
      return String(value).trim() !== "";
    })
    .map(([label, value]) => ({ label, value: String(value) }));
}

export function getDrawingSourceRecord(row, id, drawingRecords = {}) {
  const sourceRecord =
    row.sourceRecords?.find((record) => record.ID === id) ??
    drawingRecords[id]?.sourceRecords?.find((record) => record.ID === id) ??
    (drawingRecords[id]?.ID === id ? drawingRecords[id] : null);
  return sourceRecord?.evidence
    ? { ...sourceRecord.evidence, ...sourceRecord }
    : sourceRecord;
}

export function getDrawingSourceRecords(row, drawingRecords = {}) {
  return (row.drawingIds ?? []).flatMap((id) => {
    const sourceRecords = drawingRecords[id]?.sourceRecords;
    if (sourceRecords?.length) return sourceRecords;
    const sourceRecord = getDrawingSourceRecord(row, id, drawingRecords);
    return sourceRecord ? [sourceRecord] : [];
  });
}

export function getDrawingSheet(row, drawingRecords = {}) {
  const mappedSheets = [];
  for (const record of getDrawingSourceRecords(row, drawingRecords)) {
    const sheet = String(record["Drawing Sheet"] ?? "").trim();
    if (sheet && !mappedSheets.includes(sheet)) mappedSheets.push(sheet);
  }
  if (mappedSheets.length) return mappedSheets.join("; ");
  return String(row.drawingSheet ?? "").trim();
}

export function getDrawingPage(row, drawingRecords = {}) {
  const mappedPages = [];
  for (const record of getDrawingSourceRecords(row, drawingRecords)) {
    const page = String(record["PDF Page"] ?? "").trim();
    if (page && !mappedPages.includes(page)) mappedPages.push(page);
  }
  if (mappedPages.length) return mappedPages.join("; ");
  return String(row.drawingPage ?? "").trim();
}

function normalizedContextText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().toUpperCase();
}

function normalizedSection(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function pageNumber(value) {
  return String(value ?? "").match(/\d+/)?.[0] ?? "";
}

function stableHash(value) {
  let hash = 2166136261;
  for (const character of String(value)) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function createLegacyReviewKey(record, datasetId = "legacy-matches", version = "potential_requirement_matches_v2.csv") {
  const identity = [
    "legacy-v2",
    record["Drawing ID"] ?? "",
    record["Specification ID"] ?? "",
    record.Property ?? "",
    record["Drawing Requirement"] ?? "",
    record["Specification Requirement"] ?? "",
  ].join("\u001f");
  return `${datasetId}:${version}:${stableHash(identity)}`;
}

export function validateReview(form, rows, currentReviewKey, currentRow) {
  if (!form || typeof form !== "object" || Array.isArray(form)) {
    return "Review form is missing or invalid.";
  }
  if (!DECISION_VALUES.has(form.decision)) return "Choose a valid human review decision before saving.";
  if (typeof form.reviewer !== "string" || !form.reviewer.trim()) {
    return "Enter the reviewer identity before saving.";
  }
  if (!REQUIRED_LABEL_VALUES.has(form.sameAssembly)) {
    return "Select Same Assembly: YES, NO, or UNCERTAIN.";
  }
  if (!REQUIRED_LABEL_VALUES.has(form.pairLabel)) {
    return "Select Reviewer Pair Label: YES, NO, or UNCERTAIN.";
  }
  if (!REQUIRED_LABEL_VALUES.has(form.discrepancyLabel)) {
    return "Select Reviewer Discrepancy Label: YES, NO, or UNCERTAIN.";
  }
  if (form.pairLabel === "YES" && form.sameAssembly !== "YES") {
    return "A YES pair label requires Same Assembly to be YES.";
  }
  if (form.discrepancyLabel === "YES" && form.pairLabel !== "YES") {
    return "A discrepancy cannot be YES unless the reviewer pair label is YES.";
  }
  if (
    form.decision === "confirmed" &&
    (form.sameAssembly !== "YES" || form.pairLabel !== "YES" || form.discrepancyLabel !== "YES")
  ) {
    return "Confirmed conflict requires YES for same assembly, pair label, and discrepancy.";
  }
  if (form.decision === "not-conflict" && form.discrepancyLabel === "YES") {
    return "Not a conflict cannot be selected when Reviewer Discrepancy Label is YES.";
  }
  if (
    form.decision === "confirmed" &&
    (typeof form.supportingSource !== "string" || !form.supportingSource.trim())
  ) {
    return "Add an explanation with supporting drawing/specification source references.";
  }
  if (form.decision === "confirmed" && currentRow) {
    const cited = form.supportingSource.toLowerCase();
    const includesAny = (values) =>
      values.some((value) => String(value ?? "").trim() && cited.includes(String(value).trim().toLowerCase()));
    const hasDrawingReference = includesAny([
      ...(currentRow.drawingIds ?? []),
      currentRow.drawingPage,
      currentRow.drawingSheet,
    ]);
    const hasSpecificationReference = includesAny([
      ...(currentRow.specificationIds ?? []),
      currentRow.specificationPage,
      currentRow.specificationSection,
    ]);
    if (!hasDrawingReference || !hasSpecificationReference) {
      return "Cite at least one source reference from both the drawing and specification evidence.";
    }
  }
  if (
    form.decision === "clarification" &&
    (typeof form.comment !== "string" || !form.comment.trim())
  ) {
    return "Add a reviewer note for a clarification request.";
  }
  if (form.decision === "duplicate") {
    if (!form.duplicateOf || form.duplicateOf === currentReviewKey) {
      return "Choose a different finding in this dataset as the duplicate target.";
    }
    if (!rows.some((row) => row.reviewKey === form.duplicateOf)) {
      return "The duplicate target must belong to the current dataset and version.";
    }
  }
  return "";
}

export function buildReviewBackup(dataset, reviews, exportedAt = new Date().toISOString()) {
  return {
    format: "construction-document-review-backup",
    backupVersion: REVIEW_BACKUP_VERSION,
    exportedAt,
    dataset: {
      id: dataset.id,
      version: dataset.version,
      sourceFile: dataset.provenance?.sourceFile ?? "",
      sourceSheet: dataset.provenance?.sourceSheet ?? "",
    },
    reviews: Object.values(reviews).filter(
      (review) => review.datasetId === dataset.id && review.datasetVersion === dataset.version,
    ),
  };
}

function validTimestamp(value) {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Date.parse(value));
}

function assertReviewRecord(review, dataset, rowsByKey) {
  const row = rowsByKey.get(review.reviewKey);
  if (
    !row ||
    review.datasetId !== dataset.id ||
    review.datasetVersion !== dataset.version ||
    review.reviewKey !== row.reviewKey
  ) {
    throw new Error("The backup contains a review for a different dataset finding.");
  }
  if (
    review.sourceIdentity !== row.sourceIdentity ||
    review.property !== row.property ||
    JSON.stringify(review.sourceIds?.drawing ?? []) !== JSON.stringify(row.drawingIds ?? []) ||
    JSON.stringify(review.sourceIds?.specification ?? []) !== JSON.stringify(row.specificationIds ?? [])
  ) {
    throw new Error(`The backup source identity does not match finding ${row.sourceIdentity}.`);
  }
  const expectedSnapshot = {
    drawingRequirement: row.drawingRequirement,
    specificationRequirement: row.specificationRequirement,
    drawingPage: row.drawingPage,
    specificationPage: row.specificationPage,
    machineAssessment: row.assessment,
    machineReason: row.reason,
    drawingSourceText: row.drawingSourceText,
    specificationSourceText: row.specificationSourceText,
    drawingSheet: row.drawingSheet,
    property: row.property,
  };
  if (
    !review.sourceSnapshot ||
    Object.entries(expectedSnapshot).some(
      ([key, value]) => review.sourceSnapshot[key] !== value,
    )
  ) {
    throw new Error(`The backup source snapshot does not match finding ${row.sourceIdentity}.`);
  }
  if (
    review.provenance?.sourceFile !== dataset.provenance?.sourceFile ||
    review.provenance?.sourceSheet !== dataset.provenance?.sourceSheet
  ) {
    throw new Error(`The backup provenance does not match finding ${row.sourceIdentity}.`);
  }
  if (!validTimestamp(review.createdAt) || !validTimestamp(review.reviewedAt)) {
    throw new Error(`The backup timestamps are invalid for finding ${row.sourceIdentity}.`);
  }
  const error = validateReview(review, [...rowsByKey.values()], review.reviewKey, row);
  if (error) {
    throw new Error(`The backup review for ${row.sourceIdentity} is invalid: ${error}`);
  }
  if (!Array.isArray(review.auditHistory) || review.auditHistory.length === 0) {
    throw new Error(`The backup review history is missing for finding ${row.sourceIdentity}.`);
  }
  for (const [index, entry] of review.auditHistory.entries()) {
    if (!validTimestamp(entry.reviewedAt)) {
      throw new Error(`The backup history timestamp is invalid for finding ${row.sourceIdentity}.`);
    }
    const historyError = validateReview(entry, [...rowsByKey.values()], review.reviewKey, row);
    if (historyError) {
      throw new Error(
        `Backup history entry ${index + 1} for ${row.sourceIdentity} is invalid: ${historyError}`,
      );
    }
  }
}

export function validateReviewBackup(backup, dataset, rows = []) {
  if (
    !backup ||
    backup.format !== "construction-document-review-backup" ||
    backup.backupVersion !== REVIEW_BACKUP_VERSION ||
    !Array.isArray(backup.reviews)
  ) {
    throw new Error("This is not a supported review backup.");
  }
  if (backup.dataset?.id !== dataset.id || backup.dataset?.version !== dataset.version) {
    throw new Error(
      `Backup dataset/version (${backup.dataset?.id ?? "unknown"} / ${backup.dataset?.version ?? "unknown"}) does not match the selected dataset (${dataset.id} / ${dataset.version}).`,
    );
  }
  if (
    backup.dataset?.sourceFile !== (dataset.provenance?.sourceFile ?? "") ||
    backup.dataset?.sourceSheet !== (dataset.provenance?.sourceSheet ?? "")
  ) {
    throw new Error("Backup source file or sheet does not match the selected dataset.");
  }
  const rowsByKey = new Map(rows.map((row) => [row.reviewKey, row]));
  if (rowsByKey.size !== rows.length) {
    throw new Error("The selected dataset contains ambiguous review keys.");
  }
  const importedKeys = new Set();
  for (const review of backup.reviews) {
    if (!review || typeof review !== "object" || Array.isArray(review)) {
      throw new Error("The backup contains an invalid review record.");
    }
    if (
      review.datasetId !== dataset.id ||
      review.datasetVersion !== dataset.version ||
      typeof review.reviewKey !== "string" ||
      !review.reviewKey.startsWith(`${dataset.id}:${dataset.version}:`) ||
      importedKeys.has(review.reviewKey)
    ) {
      throw new Error("The backup contains a review from a different dataset or version.");
    }
    importedKeys.add(review.reviewKey);
    assertReviewRecord(review, dataset, rowsByKey);
  }
  return backup;
}

export function protectSpreadsheetCell(value) {
  const text = String(value ?? "");
  return /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
}

export function toCsv(rows, headers) {
  const quote = (value) => `"${protectSpreadsheetCell(value).replaceAll('"', '""')}"`;
  return [headers, ...rows]
    .map((row) => row.map(quote).join(","))
    .join("\r\n");
}

export function createExtractionContextMatcher(blocks) {
  const blocksByText = new Map();
  for (const block of blocks) {
    const text = normalizedContextText(block.exact_text || block.text);
    if (!text) continue;
    const matches = blocksByText.get(text) ?? [];
    matches.push(block);
    blocksByText.set(text, matches);
  }

  return (row) => {
    const textCandidates = [...new Set([
      normalizedContextText(row.specificationSourceText),
      normalizedContextText(row.specificationRequirement),
    ].filter(Boolean))];
    const section = normalizedSection(row.specificationSection);
    const pdfPage = pageNumber(row.specificationPage);
    if (!textCandidates.length || !section || !pdfPage) {
      return {
        status: "unavailable",
        reason: "Exact specification text, section, and PDF page are required for a verified source-context mapping.",
        record: null,
      };
    }

    const exactTextMatches = textCandidates.flatMap((text) => blocksByText.get(text) ?? []);
    const contextMatches = exactTextMatches.filter(
      (block) =>
        normalizedSection(block.spec_section) === section &&
        pageNumber(block.pdf_page) === pdfPage,
    );
    if (contextMatches.length !== 1) {
      return {
        status: "unavailable",
        reason:
          contextMatches.length > 1
            ? "Multiple extracted blocks have the same exact text, section, and PDF page; context was not assigned."
            : exactTextMatches.length
              ? "Exact text was found, but section and/or PDF page context did not agree."
              : "No extracted block matched the original specification text exactly.",
        record: null,
      };
    }
    return {
      status: "verified",
      reason: "Unique match by exact extracted text, specification section, and PDF page.",
      record: contextMatches[0],
    };
  };
}

export function matchExtractionSourceContext(row, blocks) {
  return createExtractionContextMatcher(blocks)(row);
}

export function createSpecificationSourceMatcher(records) {
  const recordsById = new Map();
  for (const record of records) {
    const id = String(record.ID ?? "").trim();
    if (!id) continue;
    const matches = recordsById.get(id) ?? [];
    matches.push(record);
    recordsById.set(id, matches);
  }

  return (row) => {
    const ids = row?.specificationIds ?? [];
    const texts = new Set(
      [row?.specificationRequirement, row?.specificationSourceText]
        .map((value) => String(value ?? "").trim())
        .filter(Boolean),
    );
    const section = String(row?.specificationSection ?? "").trim();
    const page = String(row?.specificationPage ?? "").trim();
    if (ids.length !== 1 || !texts.size || !section || !page) {
      return {
        status: "unavailable",
        reason: "One specification ID, exact text, section, and PDF page are required for a source check.",
        record: null,
      };
    }

    const idRecords = recordsById.get(String(ids[0]).trim()) ?? [];
    const matches = idRecords.filter(
      (record) =>
        (texts.has(String(record.Requirement ?? "").trim()) ||
          texts.has(String(record["Source Text"] ?? "").trim())) &&
        String(record.Section ?? "").trim() === section &&
        String(record["PDF Page"] ?? "").trim() === page,
    );
    if (matches.length !== 1) {
      return {
        status: "unavailable",
        reason:
          matches.length > 1
            ? "Multiple source records match the same specification ID, text, section, and PDF page."
            : "No source record matched the specification ID, exact text, section, and PDF page.",
        record: null,
      };
    }
    return {
      status: "verified",
      reason: "Unique match by specification ID, exact text, section, and PDF page.",
      record: matches[0],
    };
  };
}
