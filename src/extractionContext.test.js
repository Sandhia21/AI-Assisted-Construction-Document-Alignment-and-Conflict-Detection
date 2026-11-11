import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseCsvDocument } from "./dataProcessing.js";
import { createExtractionContextMatcher } from "./reviewModel.js";

const extractionPath = new URL(
  "../public/data/extraction-runs/2026-11-10-run-01/extracted_blocks.csv",
  import.meta.url,
);
const bytes = readFileSync(extractionPath);
const parsed = parseCsvDocument(bytes.toString("utf8"));
const blocks = parsed.records;
const datasets = JSON.parse(
  readFileSync(new URL("../public/data/review-datasets.json", import.meta.url), "utf8"),
);

test("versioned specification context asset has its expected source schema and fingerprint", () => {
  assert.equal(blocks.length, 17156);
  for (const column of [
    "spec_section", "part", "subsection", "level_a", "level_1", "level_2", "level_3",
    "text", "exact_text", "spec_page", "pdf_page", "block_id", "leaf_depth", "x0", "y0", "x1", "y1",
  ]) {
    assert.ok(parsed.headers.includes(column), `Missing extraction provenance column: ${column}`);
  }
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "7ac7294f58d6a0630f5c69d59531ace8619aeb8c68915928c985701618b3679a",
  );
});

test("only unique exact text, section and PDF-page matches show as verified context", () => {
  const main = datasets.datasets.find((dataset) => dataset.id === "main-engine");
  assert.ok(main);
  const matchContext = createExtractionContextMatcher(blocks);
  const results = main.rows.map(matchContext);
  assert.equal(results.filter((result) => result.status === "verified").length, 143);
  assert.equal(results.filter((result) => result.status === "unavailable").length, 14);

  const roof = datasets.datasets.find((dataset) => dataset.id === "roof-simplified");
  assert.ok(roof);
  assert.ok(roof.rows.every((row) => matchContext(row).status === "unavailable"));
});
