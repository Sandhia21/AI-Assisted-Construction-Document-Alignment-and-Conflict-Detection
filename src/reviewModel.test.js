import assert from "node:assert/strict";
import test from "node:test";
import { parseCsvDocument } from "./dataProcessing.js";
import {
  buildReviewBackup,
  createLegacyReviewKey,
  formatMachineAssessment,
  formatMachineReason,
  getComparisonScreening,
  getCoverageValue,
  getDrawingPage,
  getDrawingSourceFieldValue,
  getDrawingSheet,
  getDrawingSourceRecord,
  getDrawingSourceRecords,
  getAdditionalSourceFields,
  getItemDescription,
  matchExtractionSourceContext,
  toCsv,
  validateReview,
  validateReviewBackup,
} from "./reviewModel.js";

const rows = [
  {
    reviewKey: "main-engine:v1:one",
    sourceIdentity: "D-1",
    property: "thermal resistance",
    drawingIds: ["D-1"],
    specificationIds: ["AUTO-1"],
    drawingPage: "4",
    drawingSheet: "A101",
    specificationPage: "PDF Page 710",
    specificationSection: "10 2600",
    drawingRequirement: "Drawing text",
    specificationRequirement: "R-13 minimum",
    drawingSourceText: "Drawing source",
    specificationSourceText: "R-13 minimum",
    assessment: "INSUFFICIENT_EVIDENCE",
    reason: "Needs context",
  },
  { reviewKey: "main-engine:v1:two", sourceIdentity: "D-2" },
];
const dataset = {
  id: "main-engine",
  version: "v1",
  provenance: { sourceFile: "results.xlsx", sourceSheet: "Candidate Decisions" },
};

function savedReview(overrides = {}) {
  const row = rows[0];
  const form = {
    decision: "confirmed",
    reviewer: "Estimator",
    sameAssembly: "YES",
    pairLabel: "YES",
    discrepancyLabel: "YES",
    supportingSource: "Drawing D-1 A101 page 4 contradicts specification AUTO-1 section 10 2600 page 710.",
    comment: "",
  };
  const now = "2026-11-10T00:00:00.000Z";
  return {
    ...form,
    datasetId: dataset.id,
    datasetVersion: dataset.version,
    reviewKey: row.reviewKey,
    sourceIdentity: row.sourceIdentity,
    sourceIds: { drawing: row.drawingIds, specification: row.specificationIds },
    property: row.property,
    provenance: dataset.provenance,
    sourceSnapshot: {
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
    },
    createdAt: now,
    reviewedAt: now,
    auditHistory: [{ ...form, reviewedAt: now }],
    ...overrides,
  };
}

test("legacy review keys are dataset- and version-scoped", () => {
  const record = {
    "Drawing ID": "D-1",
    "Specification ID": "AUTO-15",
    Property: "insulation",
    "Drawing Requirement": "R-30",
    "Specification Requirement": "R-13",
  };
  const first = createLegacyReviewKey(record);
  assert.match(first, /^legacy-matches:potential_requirement_matches_v2\.csv:/);
  assert.notEqual(
    createLegacyReviewKey(record, "legacy-matches", "another-version"),
    first,
  );
});

test("item descriptions use supplied source text and disclose when no description exists", () => {
  assert.equal(
    getItemDescription({
      drawingRequirement: "R-35 ROOF RIGID INSULATION BOARD SYSTEM,",
      specificationRequirement: "R-30 minimum.",
    }),
    "Compare roof insulation R-value requirements. Drawing: R-35 ROOF RIGID INSULATION BOARD SYSTEM,; specification: R-30 minimum.",
  );
  assert.equal(
    getItemDescription({
      raw: { "Item Description": "Roof insulation assembly" },
      drawingRequirement: "Other source text",
    }),
    "Roof insulation assembly",
  );
  assert.equal(
    getItemDescription({ property: "length", drawingRequirement: "12 ft", specificationRequirement: "10 ft" }),
    "Comparison needs clarification; property or assembly information is insufficient.",
  );
  assert.match(
    getItemDescription({ property: "height", drawingRequirement: "6 ft" }),
    /specification evidence is unavailable/,
  );
});

test("advisory screening separates unrelated fence height, gate height and wire dimensions", () => {
  const result = getComparisonScreening({
    drawingRequirement: "Fence height: 6 ft.",
    specificationRequirement: "Use 9 gauge wire.",
  });
  assert.equal(result.status, "alignment-needs-clarification");
  assert.equal(result.message, "Property or assembly alignment needs clarification.");
  assert.equal(getComparisonScreening({
    drawingRequirement: "Gate height: 6 ft.",
    specificationRequirement: "Wire diameter: 0.12 in.",
  }).status, "alignment-needs-clarification");
});

test("advisory screening declines clauses with multiple dimensions", () => {
  const result = getComparisonScreening({
    drawingRequirement: "Fence height 6 ft with 9 gauge wire.",
    specificationRequirement: "Fence height 72 in with 10 gauge wire.",
  });
  assert.equal(result.status, "alignment-needs-clarification");
});

test("advisory screening normalizes compatible units without deciding a conflict", () => {
  const result = getComparisonScreening({
    drawingRequirement: "Fence height: 6 ft.",
    specificationRequirement: "Fence height: 72 inches.",
  });
  assert.equal(result.status, "comparable-measurements-needs-review");
  assert.match(result.message, /same value for fence height/);
  assert.match(result.message, /Drawing: 6 ft; specification: 72 inches/);
  assert.match(result.message, /Applicability, assembly scope, and conflict still need human review/);
});

test("advisory screening preserves minimum requirements without treating value differences as conflict", () => {
  const result = getComparisonScreening({
    drawingRequirement: "R-35 roof rigid insulation board system.",
    specificationRequirement: "R-30 minimum.",
  });
  assert.equal(result.status, "comparable-measurements-needs-review");
  assert.match(result.message, /Measurements differ for r value/);
  assert.match(result.message, /Drawing: R-35; specification: R-30 \(minimum\)/);
  assert.doesNotMatch(result.message, /conflict detected/i);
});

test("coverage display preserves zero and false and explains missing source values", () => {
  assert.equal(getCoverageValue({ Candidates: "0", "Is Target Sheet": "false" }, "Candidates"), "0");
  assert.equal(getCoverageValue({ Candidates: 0, "Is Target Sheet": false }, "Is Target Sheet"), "false");
  assert.equal(getCoverageValue({ "Sheet Title": "" }, "Sheet Title"), "Unavailable in source data");
  assert.equal(getCoverageValue({ "Sheet Title": "" }, "Quality Flags"), "Source field not supplied");
  assert.equal(getCoverageValue({ "Quality Flags": "" }, "Quality Flags"), "No flags reported.");
  assert.equal(getCoverageValue({ "Top Entity Types": " " }, "Top Entity Types"), "No entities detected.");
  assert.equal(getCoverageValue({ "Quality Flags": "0" }, "Quality Flags"), "0");
  assert.equal(getCoverageValue({ "Top Entity Types": false }, "Top Entity Types"), "false");
});

test("drawing-only unused fields retain source values and label only their source blanks", () => {
  assert.equal(getDrawingSourceFieldValue({ Section: "" }, "Section"), "Not used for drawing records.");
  assert.equal(getDrawingSourceFieldValue({ "Level 1": "2. PRODUCTS" }, "Level 1"), "2. PRODUCTS");
  assert.equal(getDrawingSourceFieldValue({ "Drawing Sheet": "" }, "Drawing Sheet"), "");
});

test("additional source fields expose supplied scalar fields without duplicating mapped evidence", () => {
  assert.deepEqual(
    getAdditionalSourceFields({
      raw: {
        "Drawing Requirement": "Already shown",
        "Item Description": "Roof assembly",
        "Review Note": "Check the sheet reference.",
        "Empty Field": "   ",
        "_internal": "Do not show",
        comparisons: [{ "Specification ID": "AUTO-1" }],
      },
    }),
    [
      { label: "Item Description", value: "Roof assembly" },
      { label: "Review Note", value: "Check the sheet reference." },
    ],
  );
  assert.deepEqual(getAdditionalSourceFields({ raw: null }), []);
});

test("drawing source details use exact drawing IDs and preserve mapped record identity", () => {
  const sourceRecord = {
    ID: "D-1",
    "Drawing Sheet": "A101",
    "PDF Page": "12",
    "Entity ID/Tag": "169",
    recordIdentity: "record-identity",
  };
  const row = {
    drawingIds: ["D-1", "D-2"],
    sourceRecords: [],
  };
  const records = {
    "D-1": { ID: "D-1", sourceRecords: [sourceRecord] },
    "D-2": { ID: "different-id", "Drawing Sheet": "A999" },
  };

  assert.equal(getDrawingSourceRecord(row, "D-1", records), sourceRecord);
  assert.deepEqual(getDrawingSourceRecords(row, records), [sourceRecord]);
  assert.equal(getDrawingSheet(row, records), "A101");
  assert.equal(getDrawingPage(row, records), "12");
});

test("drawing evidence refresh enriches image data without replacing the source entity tag", () => {
  const row = {
    drawingIds: ["D-1"],
    sourceRecords: [{
      ID: "D-1",
      "Entity ID/Tag": "tag-b",
      "Drawing Sheet": "A530",
      evidence: {
        ID: "D-1",
        "Entity ID/Tag": "tag-a",
        imageStatus: "available",
        imageUrl: "/evidence/shared.jpg",
      },
    }],
  };
  const record = getDrawingSourceRecord(row, "D-1");
  assert.equal(record["Entity ID/Tag"], "tag-b");
  assert.equal(record.imageStatus, "available");
  assert.equal(record.imageUrl, "/evidence/shared.jpg");
});

test("drawing details retain separate source rows sharing one crop ID", () => {
  const row = { drawingIds: ["D-xref"], sourceRecords: [] };
  const sourceRecords = [
    { ID: "D-xref", "Entity ID/Tag": "tag-a", imageUrl: "/evidence/shared.jpg" },
    { ID: "D-xref", "Entity ID/Tag": "tag-b", imageUrl: "/evidence/shared.jpg" },
  ];
  assert.deepEqual(
    getDrawingSourceRecords(row, {
      "D-xref": { sourceRecords },
    }).map((record) => record["Entity ID/Tag"]),
    ["tag-a", "tag-b"],
  );
  assert.equal(getDrawingPage({ drawingIds: ["unmapped"], drawingPage: "7" }, {}), "7");
});

test("confirmed conflict requires identity, affirmative labels and cited support", () => {
  const valid = {
    decision: "confirmed",
    reviewer: "Estimator",
    sameAssembly: "YES",
    pairLabel: "YES",
    discrepancyLabel: "YES",
    supportingSource: "Drawing D-1 page 4 contradicts specification AUTO-1 section 2.",
  };
  assert.equal(validateReview(valid, rows, rows[0].reviewKey, rows[0]), "");
  assert.match(validateReview({ ...valid, reviewer: "" }, rows, rows[0].reviewKey, rows[0]), /identity/);
  assert.match(validateReview({ ...valid, sameAssembly: "NO" }, rows, rows[0].reviewKey, rows[0]), /Same Assembly/);
  assert.match(validateReview({ ...valid, pairLabel: "NO" }, rows, rows[0].reviewKey, rows[0]), /discrepancy cannot be YES/);
  assert.match(validateReview({ ...valid, supportingSource: "" }, rows, rows[0].reviewKey, rows[0]), /source references/);
  assert.match(validateReview({ ...valid, supportingSource: "The two texts contradict." }, rows, rows[0].reviewKey, rows[0]), /both the drawing and specification/);
  assert.match(validateReview({ ...valid, decision: "accepted" }, rows, rows[0].reviewKey, rows[0]), /valid human review decision/);
});

test("contradictory labels and invalid duplicate targets are rejected", () => {
  const base = {
    reviewer: "Reviewer",
    sameAssembly: "NO",
    pairLabel: "YES",
    discrepancyLabel: "NO",
  };
  assert.match(validateReview({ ...base, decision: "not-conflict" }, rows, rows[0].reviewKey), /pair label requires Same Assembly/);
  assert.match(validateReview({ ...base, sameAssembly: "YES", pairLabel: "NO", discrepancyLabel: "YES", decision: "not-conflict" }, rows, rows[0].reviewKey), /cannot be YES/);
  assert.match(validateReview({ ...base, sameAssembly: "YES", pairLabel: "YES", discrepancyLabel: "YES", decision: "not-conflict" }, rows, rows[0].reviewKey), /Not a conflict cannot/);
  const duplicate = { ...base, decision: "duplicate", sameAssembly: "UNCERTAIN", pairLabel: "UNCERTAIN", discrepancyLabel: "UNCERTAIN" };
  assert.match(validateReview({ ...duplicate, duplicateOf: rows[0].reviewKey }, rows, rows[0].reviewKey), /different finding/);
  assert.match(validateReview({ ...duplicate, duplicateOf: "other-dataset:key" }, rows, rows[0].reviewKey), /current dataset/);
  assert.equal(validateReview({ ...duplicate, duplicateOf: rows[1].reviewKey }, rows, rows[0].reviewKey), "");
});

test("needs clarification requires notes", () => {
  const form = {
    decision: "clarification",
    reviewer: "Reviewer",
    sameAssembly: "UNCERTAIN",
    pairLabel: "UNCERTAIN",
    discrepancyLabel: "UNCERTAIN",
  };
  assert.match(validateReview(form, rows, rows[0].reviewKey), /clarification request/);
  assert.equal(validateReview({ ...form, comment: "Confirm the relevant assembly." }, rows, rows[0].reviewKey), "");
});

test("JSON backups preserve dataset provenance and reject a different version", () => {
  const saved = { [rows[0].reviewKey]: savedReview() };
  const backup = buildReviewBackup(dataset, saved, "2026-11-10T00:00:00.000Z");
  assert.equal(backup.dataset.sourceFile, "results.xlsx");
  assert.equal(validateReviewBackup(backup, dataset, rows).reviews.length, 1);
  assert.throws(() => validateReviewBackup(backup, { ...dataset, version: "v2" }), /does not match/);
  assert.throws(
    () => validateReviewBackup({ ...backup, reviews: [{ ...backup.reviews[0], decision: "invalid" }] }, dataset, rows),
    /valid human review decision/,
  );
  assert.throws(
    () => validateReviewBackup({ ...backup, reviews: [{ ...backup.reviews[0], reviewKey: "main-engine:v1:absent" }] }, dataset, rows),
    /different dataset finding/,
  );
  assert.throws(
    () => validateReviewBackup({ ...backup, reviews: [{ ...backup.reviews[0], sourceIdentity: "another finding" }] }, dataset, rows),
    /source identity does not match/,
  );
});

test("CSV export preserves multiline Unicode and quotes while neutralizing formulas", () => {
  const text = toCsv(
    [["R-30, \"Type X\"\nverified 日本語", "=1+1"]],
    ["Evidence", "User value"],
  );
  const parsed = parseCsvDocument(text);
  assert.equal(parsed.records[0].Evidence, 'R-30, "Type X"\nverified 日本語');
  assert.equal(parsed.records[0]["User value"], "'=1+1");
});

test("extraction source context only joins on exact text, section and PDF page", () => {
  const row = {
    specificationRequirement: "R-13 minimum",
    specificationSourceText: "R-13 minimum",
    specificationSection: "10 2600",
    specificationPage: "PDF Page 710",
  };
  const exact = {
    exact_text: "R-13 minimum",
    spec_section: "102600",
    spec_page: "45",
    pdf_page: "710",
    part: "PART 2 PRODUCTS",
    subsection: "2.1 INSULATION",
    level_a: "A. Thermal insulation",
    level_1: "1. Mineral wool",
    level_2: "",
    level_3: "",
    text: "R-13 minimum",
    project_name: "Test Project",
    specification_name: "Test Project Manual",
    specification_date: "2025-01-01",
    related_section: "10 2600",
    block_id: "18",
    x0: "10",
    y0: "20",
    x1: "30",
    y1: "40",
  };
  const match = matchExtractionSourceContext(row, [exact]);
  assert.equal(match.status, "verified");
  assert.equal(match.record.spec_page, "45");
  assert.equal(match.record.pdf_page, "710");
  assert.equal(match.record.block_id, "18");
  assert.equal(match.record.specification_name, "Test Project Manual");
  assert.equal(match.record.related_section, "10 2600");
  assert.equal(matchExtractionSourceContext(row, [{ ...exact, pdf_page: "711" }]).status, "unavailable");
  assert.equal(matchExtractionSourceContext(row, [exact, exact]).status, "unavailable");
});

test("legacy specification IDs never upgrade a conflicting row to verified evidence", () => {
  const legacyRow = {
    specificationRequirement: "Provide insulation with R-13 minimum.",
    specificationSourceText: "Provide insulation with R-13 minimum.",
    specificationSection: "07 2100",
    specificationPage: "PDF Page 88",
  };
  const unrelatedAutoRecord = {
    ID: "AUTO-00015",
    Requirement: "Provide LEED documentation.",
    spec_section: "01 8100",
    pdf_page: "12",
  };
  const result = matchExtractionSourceContext(legacyRow, [unrelatedAutoRecord]);
  assert.equal(result.status, "unavailable");
  assert.equal(result.record, null);
});

test("drawing sheet display uses exact drawing-source IDs and does not invent a mapping", () => {
  const row = { drawingIds: ["92021e96fd98e21d_req"], drawingSheet: "" };
  const evidence = {
    "92021e96fd98e21d_req": {
      ID: "92021e96fd98e21d_req",
      "Drawing Sheet": "A110.2",
    },
  };
  assert.equal(getDrawingSheet(row, evidence), "A110.2");
  assert.equal(getDrawingSheet({ drawingIds: ["unmapped"], drawingSheet: "" }, {}), "");
  assert.equal(
    getDrawingSheet(
      { drawingIds: ["mapped", "also-mapped"] },
      {
        mapped: { ID: "mapped", "Drawing Sheet": "A110.2" },
        "also-mapped": { ID: "also-mapped", "Drawing Sheet": "A111" },
      },
    ),
    "A110.2; A111",
  );
});

test("machine reason codes have readable labels while source codes remain unchanged", () => {
  assert.equal(
    formatMachineReason("ASSEMBLY_NOT_ESTABLISHED;MATERIAL_NOT_ESTABLISHED"),
    "Assembly not established; Material not established",
  );
  const original = "ASSEMBLY_NOT_ESTABLISHED;MATERIAL_NOT_ESTABLISHED";
  assert.equal(toCsv([[original]], ["Machine Reason"]).includes(original), true);
  assert.equal(formatMachineReason("A human-readable source reason."), "A human-readable source reason.");
  assert.equal(formatMachineAssessment("INSUFFICIENT_EVIDENCE"), "No actionable assessment");
  assert.equal(formatMachineAssessment("POSSIBLE_CONFLICT"), "POSSIBLE_CONFLICT");
});
