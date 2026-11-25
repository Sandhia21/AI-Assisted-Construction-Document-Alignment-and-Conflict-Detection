import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  getComparisonScreening,
  getDrawingPage,
  getDrawingSheet,
  getDrawingSourceFieldValue,
  getItemDescription,
} from "./reviewModel.js";
import { parseCsvDocument } from "./dataProcessing.js";

const datasets = JSON.parse(
  readFileSync(new URL("../public/data/review-datasets.json", import.meta.url), "utf8"),
);
const evidence = JSON.parse(
  readFileSync(new URL("../public/data/drawing-evidence.json", import.meta.url), "utf8"),
);

test("main queue is the V5 retrieval-enhanced 386 numerical findings", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  assert.ok(main);
  assert.equal(main.provenance.sourceSheet, "Key Findings");
  assert.equal(main.version, "V5 Retrieval Enhanced");
  assert.equal(main.rows.length, 386);
  assert.equal(main.rows.filter((row) => row.assessment === "INSUFFICIENT_EVIDENCE").length, 378);
  assert.equal(main.rows.filter((row) => row.assessment === "COMPATIBLE_VALUES").length, 3);
  assert.equal(main.rows.filter((row) => row.assessment === "NOT_APPLICABLE").length, 5);
  assert.equal(new Set(main.rows.map((row) => row.reviewKey)).size, 386);
  assert.ok(main.rows.every((row) => row.sourceIdentity === row.drawingIds.join("; ")));
  assert.ok(main.rows.every((row) => row.sourceRecords.length === row.drawingIds.length));
  assert.ok(main.rows.every((row) => row.sourceRecords.every(
    (source) => source.evidence?.imageStatus === "available" && source.evidence.imageUrl,
  )));
  assert.equal(datasets.diagnostics.v5SheetCounts["Candidate Matches"], 1921);
  assert.equal(datasets.diagnostics.v5SheetCounts["Rejected Candidates"], 30);
  assert.equal(datasets.diagnostics.v5SheetCounts["Unmatched Drawing Rows"], 36);
  assert.equal(datasets.diagnostics.v5CandidateMatches.length, 1921);
  assert.equal(datasets.diagnostics.v5RejectedCandidates.length, 30);
  assert.equal(datasets.diagnostics.v5UnmatchedDrawingRows.length, 36);
  assert.equal(datasets.diagnostics.v5UnmatchedDrawings.length, 33);
  assert.equal(datasets.diagnostics.v5UnmatchedSpecs.length, 55);
  assert.deepEqual(datasets.diagnostics.v5SpecificationEvidenceAudit, {
    sourceFile: "Final_Text_Extraction(1).csv",
    sourceRecordCount: 10222,
    referenceCount: 386,
    referencesFoundById: 386,
    exactTextSectionPageMatches: 350,
    unverifiedReferenceCount: 36,
  });
  assert.equal(main.provenance.sourceRunDate, "Not supplied");
});

test("roof findings retain all nine comparisons, drawing IDs, pages and sheets", () => {
  const roof = datasets.datasets.find((dataset) => dataset.id === "roof-simplified");
  assert.ok(roof);
  assert.equal(roof.rows.length, 6);
  assert.equal(roof.rows.reduce((total, row) => total + row.comparisonCount, 0), 9);
  for (const [finding, drawingIds] of [
    ["F-01", ["c0aa1c54b3f0eb14_req"]],
    ["F-04", ["a633aee643d3a268_req", "c8403b8bdb9ea1a8_req"]],
  ]) {
    const row = roof.rows.find((item) => item.sourceIdentity === finding);
    assert.deepEqual(row.drawingIds, drawingIds);
    assert.ok(row.humanReviewSource);
  }
  const references = roof.rows.flatMap((row) => row.sourceRecords);
  assert.ok(references.some((row) => row.ID === "c0aa1c54b3f0eb14_req" && row["PDF Page"] === "31" && row["Drawing Sheet"] === "A190"));
  assert.ok(references.some((row) => row.ID === "a633aee643d3a268_req" && row["PDF Page"] === "35" && row["Drawing Sheet"] === "A351"));
  assert.ok(references.some((row) => row.ID === "c8403b8bdb9ea1a8_req" && row["PDF Page"] === "36" && row["Drawing Sheet"] === "A352"));
});

test("earlier insulation versions remain separate datasets", () => {
  assert.ok(datasets.datasets.some((dataset) => dataset.id === "insulation-v3-3" && dataset.version === "V3.3 Review"));
  assert.ok(datasets.datasets.some((dataset) => dataset.id === "insulation-v3-2" && dataset.version === "V3.2 Matching"));
  for (const dataset of datasets.datasets) {
    assert.equal(new Set(dataset.rows.map((row) => row.reviewKey)).size, dataset.rows.length);
  }
});

test("all crop files are manifest-validated and candidate-row counts stay separate from images", () => {
  assert.equal(evidence.rowCount, 504);
  assert.equal(evidence.candidateRowCount, 504);
  assert.equal(evidence.records.length, 504);
  assert.equal(evidence.manifestRecordCount, 503);
  assert.equal(evidence.cropAuditRecordCount, 504);
  assert.equal(evidence.cropAuditSourceFileRecordCount, 3);
  assert.equal(evidence.archiveImageCount, 500);
  assert.equal(evidence.archiveFileCount, 500);
  assert.equal(evidence.uniqueImageContentCount, 469);
  assert.equal(evidence.duplicateImageContentCount, 31);
  assert.equal(evidence.manifestStatusCounts.ok, 500);
  assert.equal(evidence.manifestStatusCounts.placeholder_empty_rect, 3);
  assert.equal(evidence.imageStatusCounts.available, 500);
  assert.equal(evidence.uniqueIdImageStatusCounts["crop-failed"], 3);
  assert.equal(evidence.candidateRowImageStatusCounts.available, 501);
  assert.equal(evidence.candidateRowImageStatusCounts["crop-failed"], 3);
  assert.equal(new Set(evidence.records.map((record) => record.imageUrl).filter(Boolean)).size, 500);
  assert.equal(new Set(evidence.records.map((record) => record.recordIdentity)).size, 504);
  assert.deepEqual(evidence.latestEmbeddedCropAudit, {
    sourceFile: "automatic_requirements (8).csv",
    sourceSha256: evidence.latestEmbeddedCropAudit.sourceSha256,
    sourceRecordCount: 504,
    validEmbeddedImageCount: 504,
    imageFormatCounts: { "image/jpeg": 501, "image/png": 3 },
    uniqueImageContentCount: 470,
    matchedDeliveredImageHashCount: 501,
    hashMismatchCount: 0,
    failedCropCount: 3,
    failedCropIds: [
      "b6536fdcb0b3bbb1_req",
      "16c96baf276514c4_req",
      "7d0a6d3416ea7f6e_req",
    ],
  });
  assert.match(evidence.latestEmbeddedCropAudit.sourceSha256, /^[a-f0-9]{64}$/);
  for (const id of [
    "c0aa1c54b3f0eb14_req",
    "a633aee643d3a268_req",
    "c8403b8bdb9ea1a8_req",
  ]) {
    assert.equal(evidence.byId[id].manifest.status, "ok");
    assert.equal(evidence.byId[id].imageStatus, "available");
    assert.ok(evidence.byId[id].imageUrl);
  }
  const roofCrop = evidence.byId.a633aee643d3a268_req;
  assert.equal(roofCrop["Drawing Sheet"], "A351");
  assert.equal(roofCrop["PDF Page"], "35");
  assert.equal(roofCrop.imageUrl, "/evidence/a633aee643d3a268_req.jpg");
  const duplicateReferences = evidence.byId.f0916b98cc58cbaf_xref.sourceRecords;
  assert.deepEqual(duplicateReferences.map((record) => record["Entity ID/Tag"]), ["161", "177"]);
  assert.equal(duplicateReferences[0].imageUrl, duplicateReferences[1].imageUrl);
  assert.ok(duplicateReferences.every((record) => record.imageStatus === "available"));

  const failedRows = evidence.records.filter((record) => record.imageStatus === "crop-failed");
  assert.equal(failedRows.length, 3);
  assert.ok(failedRows.every((record) => record.imageStatusReason === "Crop unavailable. The source text is retained; verify against the original drawing PDF."));
  const drawingSource = evidence.records[0];
  assert.equal(drawingSource.Section, "");
  assert.equal(getDrawingSourceFieldValue(drawingSource, "Section"), "Not used for drawing records.");
  for (const record of Object.values(evidence.byId)) {
    if (!record.imageUrl) continue;
    const imagePath = fileURLToPath(
      new URL(`../public/${record.imageUrl.replace(/^\/+/, "")}`, import.meta.url),
    );
    assert.ok(existsSync(imagePath), `Expected delivered image to exist: ${record.imageUrl}`);
  }

  const audit = parseCsvDocument(
    readFileSync(new URL("../reports/crop-delivery-audit.csv", import.meta.url), "utf8"),
  );
  assert.equal(audit.records.length, 504);
  assert.equal(audit.records.filter((record) => record.Status === "available").length, 501);
  assert.equal(audit.records.filter((record) => record.Status === "crop-failed").length, 3);
});

test("earlier dataset review keys remain version-scoped and unique", () => {
  const roof = datasets.datasets.find((dataset) => dataset.id === "roof-simplified");
  assert.equal(roof.rows.length, 6);
  assert.ok(roof.rows.every((row) => row.reviewKey.startsWith("roof-simplified:V3.9:")));
  for (const dataset of datasets.datasets) {
    assert.equal(new Set(dataset.rows.map((row) => row.reviewKey)).size, dataset.rows.length);
  }
});

test("main finding sheet display uses the exact drawing-source ID mapping", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  assert.ok(main);
  const row = main.rows.find((item) => item.drawingIds.includes("92021e96fd98e21d_req"));
  assert.ok(row);
  assert.equal(row.drawingSheet, "A110.2");
  assert.equal(getDrawingSheet(row, evidence.byId), "A110.2");
  assert.equal(getDrawingPage(row, evidence.byId), "27");
});

test("sponsor roof finding resolves the drawing page from its exact source ID", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  const row = main.rows.find(
    (item) =>
      item.drawingIds.includes("a633aee643d3a268_req") &&
      item.specificationIds.includes("AUTO-00489"),
  );
  assert.ok(row);
  assert.equal(row.drawingPage, "35");
  assert.equal(getDrawingSheet(row, evidence.byId), "A351");
  assert.equal(getDrawingPage(row, evidence.byId), "35");
  assert.match(getComparisonScreening(row).message, /Drawing: R-35; specification: R-30 \(minimum\)/);
  assert.doesNotMatch(getComparisonScreening(row).message, /conflict detected/i);
});

test("fence-height candidates are screened separately from wire and post dimensions", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  const row = main.rows.find(
    (item) =>
      item.drawingIds.includes("8833696d17374edb_req") &&
      item.specificationIds.includes("AUTO-02623"),
  );
  assert.ok(row);
  assert.equal(row.property, "height");
  assert.match(row.drawingRequirement, /CHAIN LINK FENCE 6'-0" HEIGHT/);
  assert.match(row.specificationRequirement, /Minimum length from face to valve 18"/);
  assert.equal(row.assessment, "INSUFFICIENT_EVIDENCE");
  assert.match(getItemDescription(row), /Compare fence height requirements/);
  assert.equal(getComparisonScreening(row).status, "alignment-needs-clarification");
});
