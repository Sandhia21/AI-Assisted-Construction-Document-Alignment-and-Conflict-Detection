import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  classifyMatches,
  classifyMatch,
  classifyRequirement,
  getAbbreviationDisposition,
  getSpecificationMapping,
  getVersionedSpecificationMapping,
  mapCsvDocument,
  parseCsvDocument,
} from "./dataProcessing.js";
import { SOURCES } from "./sourceMappings.js";
import { loadReviewDecisions, saveReviewDecisions } from "./reviewStorage.js";

function readSource(key) {
  const source = SOURCES[key];
  const text = readFileSync(
    new URL(`../public/data/${encodeURIComponent(source.file)}`, import.meta.url),
    "utf8",
  );
  const document = parseCsvDocument(text);
  return {
    document,
    ...mapCsvDocument(document, source.mappings, source.keyFields),
  };
}

test("loads the supplied match file and maps all six rows", () => {
  const { document, records, missingRequired } = readSource("matches");
  assert.equal(document.delimiter, ",");
  assert.equal(records.length, 6);
  assert.deepEqual(missingRequired, []);
  assert.equal(records[0]["Drawing ID"], "FIND-DRW-2-6");
  assert.equal(records[0]["Specification ID"], "AUTO-00015");
  assert.equal(records[0].Similarity, "0.0636");
  assert.match(records[0]["Drawing Requirement"], /EXTERIOR INSULATION SYSTEM/);
});

test("loads the supplied glossary file and maps all 727 entries", () => {
  const { document, records, missingRequired, mapping } = readSource("glossary");
  assert.equal(document.delimiter, ",");
  assert.equal(records.length, 727);
  assert.deepEqual(missingRequired, []);
  assert.equal(records[0].abbrev, "INFO");
  assert.equal(records[0].expansion, "INFORMATION");
  assert.deepEqual(mapping.map((column) => column.header), [
    "pdf_page_index",
    "abbrev",
    "expansion",
    "entity_type",
    "candidate",
  ]);
});

test("loads the supplied requirements file and maps its source columns", () => {
  const { document, records, missingRequired, missingOptional, mapping } = readSource("specifications");
  assert.equal(document.delimiter, ",");
  assert.equal(records.length, 14360);
  assert.deepEqual(missingRequired, []);
  assert.equal(records[0].ID, "AUTO-00001");
  assert.deepEqual(
    mapping.filter((column) => ["Property", "Exact Text", "Location"].includes(column.field)),
    [
      { field: "Property", header: "Topic / Property" },
      { field: "Exact Text", header: "Source Text" },
      { field: "Location", header: "PDF Page" },
    ],
  );
  assert.ok(records.some((record) => record.ID === "AUTO-00015"));
  assert.ok(missingOptional.includes("Product / Material"));
});

test("normalizes header punctuation and capitalization while preserving quoted commas", () => {
  const document = parseCsvDocument(
    '\uFEFFDRAWING_ID;SPECIFICATION_ID;Drawing_Requirement\r\nD-1;S-1;"Install panels, fasten at 24 in. OC"',
  );
  const mapped = mapCsvDocument(
    document,
    {
      "Drawing ID": { aliases: ["Drawing ID"], required: true },
      "Specification ID": { aliases: ["Specification ID"], required: true },
      "Drawing Requirement": { aliases: ["Drawing Requirement"], required: true },
      "Specification Evidence": { aliases: ["Specification Evidence"] },
    },
    ["Drawing ID", "Specification ID"],
  );
  assert.equal(document.delimiter, ";");
  assert.equal(mapped.records[0]["Drawing ID"], "D-1");
  assert.equal(mapped.records[0]["Drawing Requirement"], "Install panels, fasten at 24 in. OC");
  assert.deepEqual(mapped.missingRequired, []);
  assert.deepEqual(mapped.missingOptional, ["Specification Evidence"]);
});

test("CSV field mappings preserve source zero and false values", () => {
  const document = parseCsvDocument("Candidates,Is Target Sheet\n0,false");
  const mapped = mapCsvDocument(document, {
    Candidates: { aliases: ["Candidates"] },
    "Is Target Sheet": { aliases: ["Is Target Sheet"] },
  });
  assert.equal(mapped.records[0].Candidates, "0");
  assert.equal(mapped.records[0]["Is Target Sheet"], "false");
});

test("keeps the bundled six-row match file as source data rather than treating it as final reviewed results", () => {
  const matches = readSource("matches").records;
  assert.equal(matches.length, 6);
  assert.deepEqual(
    matches.map((row) => [row["Drawing ID"], row["Specification ID"]]),
    [
      ["FIND-DRW-2-6", "AUTO-00015"],
      ["FIND-DRW-2-6", "AUTO-00027"],
      ["FIND-DRW-2-6", "AUTO-00007"],
      ["FIND-DRW-2-10", "AUTO-00066"],
      ["FIND-DRW-2-10", "AUTO-00098"],
      ["FIND-DRW-2-10", "AUTO-00028"],
    ],
  );
  const processed = classifyMatches(matches, readSource("glossary").records);
  assert.equal(new Set(processed.map((row) => row._conflictId)).size, 6);
  assert.equal(processed[0].Similarity, matches[0].Similarity);
  assert.equal(processed[0]["Drawing Requirement"], matches[0]["Drawing Requirement"]);
  assert.equal(processed[0]._conflictId, "FIND-DRW-2-6 → AUTO-00015");
});

test("separates standalone definitions from construction requirements and general notes", () => {
  const definition = classifyRequirement("EIFS - EXTERIOR INSULATION SYSTEM", [
    { abbrev: "EIFS", expansion: "EXTERIOR INSULATION SYSTEM", pdf_page_index: "2" },
  ]);
  assert.equal(definition.classification, "ABBREVIATION_DEFINITION");

  const requirement = classifyRequirement(
    "Install EIFS over INSUL board in accordance with details.",
    [
      { abbrev: "EIFS", expansion: "EXTERIOR INSULATION SYSTEM" },
      { abbrev: "INSUL", expansion: "INSULATION" },
      { abbrev: "IN", expansion: "INCH" },
    ],
  );
  assert.equal(requirement.classification, "ABBREVIATION_WITHIN_REQUIREMENT");
  assert.deepEqual(requirement.abbreviations.map((entry) => entry.abbrev), ["EIFS", "INSUL"]);
  assert.deepEqual(requirement.abbreviations.map((entry) => entry.teamDisposition), ["retained", "retained"]);
  assert.equal(getAbbreviationDisposition("IN"), "blacklisted");

  const minMaxRequirement = classifyRequirement(
    "Steel studs, min depth as indicated and max 24 in. OC.",
    [],
  );
  assert.equal(minMaxRequirement.classification, "ACTUAL_CONSTRUCTION_REQUIREMENT");

  const note = classifyRequirement("GENERAL NOTE: coordinate with adjacent trades.", []);
  assert.equal(note.classification, "GENERAL_NOTE");
});

test("maps specification source records by exact AUTO ID and flags mismatched evidence", () => {
  const matches = readSource("matches").records;
  const specifications = readSource("specifications").records;
  for (const match of matches) {
    const mapped = getSpecificationMapping(match, specifications);
    assert.equal(mapped.idStatus, "ID found; source context conflicts");
    assert.equal(mapped.specification, null);
    assert.equal(mapped.candidateSpecification.ID, match["Specification ID"]);
    assert.equal(mapped.evidenceStatus, "Conflicting source context");
  }
  const mismatchedLegacyRow = matches.find((match) => match["Specification ID"] === "AUTO-00015");
  const mismatchedMapping = getSpecificationMapping(mismatchedLegacyRow, specifications);
  assert.equal(mismatchedMapping.specification, null);
  assert.match(mismatchedMapping.candidateSpecification.Requirement, /LEED/);
  assert.match(mismatchedMapping.reason, /does not exactly agree/);
  assert.equal(
    getSpecificationMapping({ "Specification ID": "AUTO-NOT-FOUND" }, specifications).idStatus,
    "AUTO ID not found",
  );
});

test("does not join an AUTO ID across unconfirmed specification versions", () => {
  const match = {
    "Specification ID": "REQ-1",
    "Specification Requirement": "Minimum test requirement.",
    "Specification Location": "PDF Page 12",
  };
  const newerVersionRecord = {
    ID: "REQ-1",
    Requirement: "Minimum test requirement.",
    Location: "PDF Page 12",
  };
  const mismatch = getVersionedSpecificationMapping(
    match,
    [newerVersionRecord],
    "current-queue-fingerprint",
    "different-source-fingerprint",
  );
  assert.equal(mismatch.specification, null);
  assert.equal(mismatch.candidateSpecification, null);
  assert.equal(mismatch.idStatus, "Specification source version not confirmed");

  const matchingVersion = getVersionedSpecificationMapping(
    match,
    [newerVersionRecord],
    "same-source-fingerprint",
    "same-source-fingerprint",
  );
  assert.equal(matchingVersion.evidenceStatus, "Verified");
  assert.equal(matchingVersion.specification, newerVersionRecord);
});

test("keeps identical drawing/specification pairs distinct when they are repeated", () => {
  const duplicate = {
    "Drawing ID": "D-1",
    "Specification ID": "AUTO-1",
    "Drawing Requirement": "Install panels.",
    "Specification Requirement": "Provide panels.",
    Similarity: "0.5",
  };
  const processed = classifyMatches([duplicate, duplicate]);
  assert.equal(processed[0]._conflictId, "D-1 → AUTO-1");
  assert.equal(processed[1]._conflictId, "D-1 → AUTO-1 [duplicate 2]");
});

test("review decision storage preserves existing versioned records and audit history", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const decisions = {
    "FIND-DRW-2-6 → AUTO-00015": {
      decision: "not-conflict",
      auditHistory: [{ reviewer: "Existing reviewer", reviewedAt: "2026-01-01T00:00:00.000Z" }],
    },
  };
  saveReviewDecisions(decisions, storage);
  assert.deepEqual(loadReviewDecisions(storage), decisions);
});
