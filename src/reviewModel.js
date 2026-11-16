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

export function getItemDescription(row) {
  const candidates = [
    row?.raw?.["Item Description"],
    row?.itemDescription,
    row?.drawingAssembly,
    row?.drawingMaterial,
    row?.drawingRequirement,
    row?.property,
  ];
  return (
    candidates.find((value) => String(value ?? "").trim()) ??
    "Item description not supplied in source data."
  );
}

export function getDrawingSourceRecord(row, id, drawingRecords = {}) {
  return (
    row.sourceRecords?.find((record) => record.ID === id) ??
    drawingRecords[id]?.sourceRecords?.find((record) => record.ID === id) ??
    (drawingRecords[id]?.ID === id ? drawingRecords[id] : null)
  );
}

export function getDrawingSourceRecords(row, drawingRecords = {}) {
  return (row.drawingIds ?? [])
    .map((id) => getDrawingSourceRecord(row, id, drawingRecords))
    .filter(Boolean);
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
