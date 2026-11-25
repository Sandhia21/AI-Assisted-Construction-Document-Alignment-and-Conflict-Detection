import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseCsvDocument } from "./dataProcessing.js";

const sourceUrl = new URL(
  "../public/data/specification-versions/Final_Text_Extraction(1).csv",
  import.meta.url,
);
const sourceBytes = readFileSync(sourceUrl);
const source = parseCsvDocument(sourceBytes.toString("utf8"));
const bundle = JSON.parse(
  readFileSync(new URL("../public/data/specification-versions.json", import.meta.url), "utf8"),
);
const version = bundle.versions[0];
const datasets = JSON.parse(
  readFileSync(new URL("../public/data/review-datasets.json", import.meta.url), "utf8"),
);

test("validates and fingerprints the latest extraction as an inactive source version", () => {
  assert.equal(version.sourceFile, "Final_Text_Extraction(1).csv");
  assert.equal(version.contentFingerprint, createHash("sha256").update(sourceBytes).digest("hex"));
  assert.equal(source.records.length, 10222);
  assert.equal(version.recordCount, 10222);
  assert.equal(version.active, false);
  assert.equal(version.candidateCount, 0);
  assert.equal(version.findingCount, 0);
  assert.deepEqual(version.headers, source.headers);
  assert.deepEqual(
    datasets.datasets.map((dataset) => dataset.id),
    ["main-engine", "roof-simplified", "insulation-v3-3", "insulation-v3-2"],
  );
});

test("retains the R-30 requirement, hierarchy, conditions, source text, and PDF page", () => {
  const record = source.records.find((row) => row.ID === "AUTO-00489");
  assert.ok(record);
  assert.equal(record.Section, "07 5419");
  assert.equal(record.Requirement, "R-30 minimum.");
  assert.equal(record.Conditions, "minimum; Type II");
  assert.equal(record["Source Text"], "b) R-30 minimum.");
  assert.equal(record["PDF Page"], "PDF Page 443");
  assert.match(record["Level A"], /Polyisocyanurate/);
  assert.equal(version.roofRequirement.ID, "AUTO-00489");
  assert.equal(version.roofRequirement["PDF Page"], "PDF Page 443");
});

test("reports source and script incompatibilities without converting empty requirements", () => {
  assert.equal(source.headers.length, 18);
  assert.equal(version.scriptDeclaredOutputColumnCount, 21);
  assert.deepEqual(version.scriptOutputColumnsMissingFromSource, [
    "Drawing Topic / Property",
    "BID SET Section",
    "Match Source",
  ]);
  assert.deepEqual(version.missingMetadataColumnCounts, {
    "Drawing Topic / Property": 10222,
    "BID SET Section": 10222,
    "Match Source": 10222,
  });
  assert.equal(version.emptyRequirementCount, 8);
  assert.equal(version.emptyFieldCounts.Requirement, 8);
  assert.deepEqual(new Set(version.scriptRequiredInputs), new Set([
    "extracted_blocks.csv",
    "automatic_requirements (8).csv",
  ]));
  assert.equal(version.scriptRequiredInputsAvailableInMatchingRun, false);
  assert.equal(version.active, false);
});
