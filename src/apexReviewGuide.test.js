import assert from "node:assert/strict";
import test from "node:test";
import {
  getApexReviewGuidance,
  inferDrawingGroup,
  normalizeSectionReference,
} from "./apexReviewGuide.js";

const guide = {
  records: [
    { drawingGroup: "A - Architecture", specificationSection: "07 54 19", specificationTitle: "Roofing" },
    { drawingGroup: "A - Architecture", specificationSection: "08 71 00", specificationTitle: "Hardware" },
    { drawingGroup: "AD/AS - Site", specificationSection: "31 11 00", specificationTitle: "Site work" },
    { drawingGroup: "ES - Fire Alarm", specificationSection: "28 31 11", specificationTitle: "Fire alarm" },
    { drawingGroup: "E - Electrical", specificationSection: "27 00 00", specificationTitle: "Electrical" },
    { drawingGroup: "L - Landscape", specificationSection: "31 11 00", specificationTitle: "Landscape" },
    { drawingGroup: "R - Irrigation", specificationSection: "07 00 00", specificationTitle: "Irrigation" },
  ],
};

function rowFor(sheet, section) {
  return {
    drawingIds: ["D-1"],
    specificationSection: section,
    sourceRecords: [],
    raw: {},
  };
}

function evidenceFor(sheet) {
  return { "D-1": { ID: "D-1", "Drawing Sheet": sheet } };
}

test("normalizes section spacing, separators, leading zeroes, suffixes, and divisions", () => {
  assert.deepEqual(normalizeSectionReference("07 42 13.23"), {
    type: "section",
    code: "074213",
    suffix: "23",
  });
  assert.deepEqual(normalizeSectionReference("07-4213.23"), {
    type: "section",
    code: "074213",
    suffix: "23",
  });
  assert.deepEqual(normalizeSectionReference("074213.23"), {
    type: "section",
    code: "074213",
    suffix: "23",
  });
  assert.deepEqual(normalizeSectionReference("Division 08"), {
    type: "division",
    code: "08",
  });
});

test("applies merged-cell drawing groups and specific or division-wide sections", () => {
  const roof = getApexReviewGuidance(
    rowFor("A351", "07 5419"),
    evidenceFor("A351"),
    guide,
  );
  assert.equal(roof.drawingGroup, "A - Architecture");
  assert.equal(roof.sectionLabel, "Listed in the APEX review guide.");
  assert.equal(roof.relevantSections.find((section) => section.section === "07 54 19").title, "Roofing");

  const doorHardware = getApexReviewGuidance(
    rowFor("A601", "08 71 00"),
    evidenceFor("A601"),
    guide,
  );
  assert.equal(doorHardware.sectionLabel, "Listed in the APEX review guide.");

  const decimalMismatch = getApexReviewGuidance(
    rowFor("A351", "07 42 13.22"),
    evidenceFor("A351"),
    guide,
  );
  assert.equal(decimalMismatch.sectionLabel, "Not listed in the APEX review guide.");
});

test("keeps architectural, site, electrical, security, landscape, and irrigation groups distinct", () => {
  const checks = [
    ["A101", "31 11 00", "Not listed in the APEX review guide."],
    ["AD101", "31 11 00", "Listed in the APEX review guide."],
    ["E001", "28 31 11", "Not listed in the APEX review guide."],
    ["ES112", "28 31 11", "Listed in the APEX review guide."],
    ["L-L100", "31 11 00", "Listed in the APEX review guide."],
    ["L-R100", "31 11 00", "Not listed in the APEX review guide."],
  ];
  for (const [sheet, section, expected] of checks) {
    const result = getApexReviewGuidance(
      rowFor(sheet, section),
      evidenceFor(sheet),
      guide,
    );
    assert.equal(result.sectionLabel, expected, `${sheet}, section ${section}`);
  }
  assert.equal(inferDrawingGroup(rowFor("AD101", ""), evidenceFor("AD101"), guide), "AD/AS - Site");
  assert.equal(inferDrawingGroup(rowFor("ES112", ""), evidenceFor("ES112"), guide), "ES - Fire Alarm");
});

test("reports uncertain guidance when drawing group or comparison section is unavailable", () => {
  const unknownGroup = getApexReviewGuidance(
    rowFor("X101", "07 5419"),
    evidenceFor("X101"),
    guide,
  );
  assert.equal(unknownGroup.sectionLabel, "Unable to determine from available metadata.");
  assert.equal(unknownGroup.relevantSections.length, 0);

  const unknownSection = getApexReviewGuidance(
    rowFor("A351", ""),
    evidenceFor("A351"),
    guide,
  );
  assert.equal(unknownSection.sectionLabel, "Unable to determine from available metadata.");
});
