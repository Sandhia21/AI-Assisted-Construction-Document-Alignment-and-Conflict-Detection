import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  getComparisonScreening,
  getDrawingPage,
  getDrawingSheet,
  getItemDescription,
} from "./reviewModel.js";

const datasets = JSON.parse(
  readFileSync(new URL("../public/data/review-datasets.json", import.meta.url), "utf8"),
);
const evidence = JSON.parse(
  readFileSync(new URL("../public/data/drawing-evidence.json", import.meta.url), "utf8"),
);

test("main queue is exactly the 157 Candidate Decisions, all pending machine results", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  assert.ok(main);
  assert.equal(main.provenance.sourceSheet, "Candidate Decisions");
  assert.equal(main.rows.length, 157);
  assert.ok(main.rows.every((row) => row.raw.Decision === "INSUFFICIENT_EVIDENCE"));
  assert.equal(new Set(main.rows.map((row) => row.reviewKey)).size, 157);
  assert.equal(datasets.diagnostics.duplicateSourceRows, 3);
  assert.ok(main.rows.some((row) => row.sourceIdentity.includes("identical source occurrence 2 of 2")));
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

test("all 504 drawing records and actual crop delivery states are preserved", () => {
  assert.equal(evidence.rowCount, 504);
  assert.equal(evidence.records.length, 504);
  assert.equal(evidence.manifestRecordCount, 503);
  assert.equal(evidence.archiveImageCount, 180);
  assert.equal(evidence.manifestStatusCounts.ok, 500);
  assert.equal(evidence.manifestStatusCounts.placeholder_empty_rect, 3);
  assert.equal(evidence.imageStatusCounts.available, 180);
  for (const id of [
    "c0aa1c54b3f0eb14_req",
    "a633aee643d3a268_req",
    "c8403b8bdb9ea1a8_req",
  ]) {
    assert.equal(evidence.byId[id].manifest.status, "ok");
    assert.equal(evidence.byId[id].imageStatus, "missing-delivered");
    assert.equal(evidence.byId[id].imageUrl, "");
  }
  for (const record of Object.values(evidence.byId)) {
    if (!record.imageUrl) continue;
    const imagePath = fileURLToPath(
      new URL(`../public/${record.imageUrl.replace(/^\/+/, "")}`, import.meta.url),
    );
    assert.ok(existsSync(imagePath), `Expected delivered image to exist: ${record.imageUrl}`);
  }
});

test("main finding sheet display uses the exact drawing-source ID mapping", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  assert.ok(main);
  const row = main.rows.find((item) => item.drawingIds.includes("92021e96fd98e21d_req"));
  assert.ok(row);
  assert.equal(row.drawingSheet, "");
  assert.equal(getDrawingSheet(row, evidence.byId), "A110.2");
  assert.equal(getDrawingPage(row, evidence.byId), "27");
});

test("sponsor roof finding resolves the drawing page from its exact source ID", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  const row = main.rows.find(
    (item) =>
      item.drawingIds.includes("a633aee643d3a268_req") &&
      item.specificationIds.includes("AUTO-04593"),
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
      item.specificationIds.includes("AUTO-00859"),
  );
  assert.ok(row);
  assert.equal(row.property, "length");
  assert.match(row.drawingRequirement, /CHAIN LINK FENCE 6'-0" HEIGHT/);
  assert.match(row.specificationRequirement, /0\.120-inch-diameter wire size; 48 inches high, minimum/);
  assert.equal(row.assessment, "INSUFFICIENT_EVIDENCE");
  assert.match(getItemDescription(row), /Compare fence height requirements/);
  assert.equal(getComparisonScreening(row).status, "alignment-needs-clarification");
});
