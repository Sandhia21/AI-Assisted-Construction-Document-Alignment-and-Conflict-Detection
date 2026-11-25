function detectDelimiter(text) {
  const firstRecord = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') {
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && (character === "\n" || character === "\r")) {
      break;
    } else if (!quoted) {
      firstRecord.push(character);
    }
  }
  const counts = [",", "\t", ";", "|"].map((delimiter) => ({
    delimiter,
    count: firstRecord.filter((character) => character === delimiter).length,
  }));
  return counts.sort((first, second) => second.count - first.count)[0].delimiter;
}

export function parseCsvDocument(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const delimiter = detectDelimiter(text);

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field === "") {
      quoted = true;
    } else if (character === delimiter) {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("The CSV contains an unclosed quoted field.");
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((value) => value !== "")) rows.push(row);
  }
  if (rows.length < 2) throw new Error("The CSV contains no records.");

  const headers = rows[0].map((header, index) =>
    (index === 0 ? header.replace(/^\uFEFF/, "") : header).trim(),
  );
  if (headers.some((header) => !header)) throw new Error("The CSV contains an empty column name.");
  const records = rows.slice(1).map((values, index) => {
    if (values.length !== headers.length) {
      throw new Error(
        `CSV record ${index + 2} has ${values.length} fields; expected ${headers.length}.`,
      );
    }
    const record = Object.fromEntries(headers.map((header, column) => [header, values[column]]));
    return record;
  });
  return { headers, records, delimiter };
}

function normalizeHeader(header) {
  return String(header ?? "")
    .replace(/^\uFEFF/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function mapCsvDocument(document, fieldMappings, keyFields = []) {
  const headerLookup = new Map(
    document.headers.map((header) => [normalizeHeader(header), header]),
  );
  const mapping = {};
  const missingRequired = [];
  const missingOptional = [];

  for (const [field, definition] of Object.entries(fieldMappings)) {
    const aliases = Array.isArray(definition.aliases) ? definition.aliases : [field];
    const header = aliases
      .map(normalizeHeader)
      .map((alias) => headerLookup.get(alias))
      .find(Boolean);
    if (header) mapping[field] = header;
    else if (definition.required) missingRequired.push(field);
    else missingOptional.push(field);
  }

  const records = document.records.map((sourceRecord, index) => {
    const record = { ...sourceRecord };
    for (const [field, header] of Object.entries(mapping)) {
      record[field] = sourceRecord[header];
    }
    const keyValues = keyFields.map((field) => record[field]?.trim() ?? "");
    const hasKey = keyValues.every(Boolean);
    const baseKey = hasKey
      ? keyValues.length === 1
        ? keyValues[0]
        : JSON.stringify(keyValues)
      : `record-${index + 1}`;
    return { ...record, _baseRecordKey: baseKey };
  });
  const keyCounts = new Map();
  for (const record of records) {
    keyCounts.set(record._baseRecordKey, (keyCounts.get(record._baseRecordKey) ?? 0) + 1);
  }
  const mappedRecords = records.map((record, index) => {
    const hasDuplicateKey = keyCounts.get(record._baseRecordKey) > 1;
    return {
      ...record,
      _recordKey: hasDuplicateKey ? `${record._baseRecordKey}#row-${index + 2}` : record._baseRecordKey,
      _hasDuplicateKey: hasDuplicateKey,
    };
  });
  return {
    records: mappedRecords,
    mapping: Object.entries(mapping).map(([field, header]) => ({ field, header })),
    missingRequired,
    missingOptional,
  };
}

export function parseCsv(text, requiredHeaders = [], keyColumns = []) {
  const document = parseCsvDocument(text);
  const missingHeaders = requiredHeaders.filter(
    (required) =>
      !document.headers.some((header) => normalizeHeader(header) === normalizeHeader(required)),
  );
  if (missingHeaders.length) {
    throw new Error(`The CSV is missing required columns: ${missingHeaders.join(", ")}.`);
  }
  const mapped = mapCsvDocument(
    document,
    Object.fromEntries(
      requiredHeaders.map((header) => [header, { aliases: [header], required: true }]),
    ),
    keyColumns,
  );
  return mapped.records;
}

function normalizeText(value) {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

const TEAM_ABBREVIATION_DISPOSITIONS = Object.freeze({
  EIFS: "retained",
  INSUL: "retained",
  IN: "blacklisted",
});

export function getAbbreviationDisposition(abbreviation) {
  return TEAM_ABBREVIATION_DISPOSITIONS[normalizeText(abbreviation)] ?? "not specified";
}

function containsExactToken(text, term) {
  const normalizedText = ` ${normalizeText(text)} `;
  const normalizedTerm = normalizeText(term);
  return normalizedTerm !== "" && normalizedText.includes(` ${normalizedTerm} `);
}

function glossaryEntriesInText(source, glossary) {
  const entries = new Map();
  for (const entry of glossary) {
    const abbreviation = normalizeText(entry.abbrev);
    if (!abbreviation || getAbbreviationDisposition(abbreviation) === "blacklisted") continue;
    if (!containsExactToken(source, entry.abbrev)) continue;
    const key = `${abbreviation}|${normalizeText(entry.expansion)}|${entry.pdf_page_index ?? ""}`;
    if (!entries.has(key)) {
      entries.set(key, {
        ...entry,
        teamDisposition: getAbbreviationDisposition(abbreviation),
      });
    }
  }
  return [...entries.values()];
}

function isStandaloneDefinition(source, pairedDefinitions) {
  if (pairedDefinitions.length === 0) return false;
  let remainder = normalizeText(source);
  for (const entry of pairedDefinitions) {
    for (const term of [entry.abbrev, entry.expansion]) {
      const normalizedTerm = normalizeText(term);
      if (!normalizedTerm) continue;
      const escapedTerm = normalizedTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      remainder = remainder.replace(new RegExp(`\\b${escapedTerm}\\b`, "g"), " ");
    }
  }
  remainder = remainder.replace(/\b(ABBREVIATION|ABBREVIATIONS|AND|IS|MEANS)\b/g, " ").trim();
  return remainder === "";
}

export function classifyRequirement(text, glossary = []) {
  const source = String(text ?? "").trim();
  if (!source) {
    return {
      classification: "UNCLASSIFIED_REQUIRES_REVIEW",
      abbreviations: [],
      ambiguousAbbreviations: [],
    };
  }

  if (/^(?:GENERAL NOTE|NOTE|NOTES)\b/i.test(source)) {
    return {
      classification: "GENERAL_NOTE",
      abbreviations: glossaryEntriesInText(source, glossary),
      ambiguousAbbreviations: [],
    };
  }

  const abbreviations = glossaryEntriesInText(source, glossary);
  const expansionsByAbbreviation = new Map();
  for (const entry of glossary) {
    const key = normalizeText(entry.abbrev);
    if (!key || getAbbreviationDisposition(key) === "blacklisted") continue;
    if (!key || !entry.expansion) continue;
    const expansions = expansionsByAbbreviation.get(key) ?? new Set();
    expansions.add(normalizeText(entry.expansion));
    expansionsByAbbreviation.set(key, expansions);
  }
  const ambiguousAbbreviations = abbreviations.filter(
    (entry) => (expansionsByAbbreviation.get(normalizeText(entry.abbrev))?.size ?? 0) > 1,
  );
  const hasRequirementLanguage =
    /\b(?:shall|must|provide|install|attach|fasten|cut|space(?:d)?|fabricat(?:e|ed)|comply|use(?:d)? to|is required|are required|at least|at most|not less than|not more than|minimum|min(?:imum)?|maximum|max(?:imum)?|less than|greater than|min\.|max\.)\b/i.test(
      source,
    );
  if (hasRequirementLanguage) {
    return {
      classification:
        abbreviations.length > 0
          ? "ABBREVIATION_WITHIN_REQUIREMENT"
          : "ACTUAL_CONSTRUCTION_REQUIREMENT",
      abbreviations,
      ambiguousAbbreviations,
    };
  }

  const pairedDefinitions = abbreviations.filter(
    (entry) => entry.expansion && containsExactToken(source, entry.expansion),
  );
  if (isStandaloneDefinition(source, pairedDefinitions)) {
    return { classification: "ABBREVIATION_DEFINITION", abbreviations, ambiguousAbbreviations };
  }
  if (/^ABBREVIATIONS?\b/i.test(source)) {
    return { classification: "GENERAL_NOTE", abbreviations, ambiguousAbbreviations };
  }
  return { classification: "UNCLASSIFIED_REQUIRES_REVIEW", abbreviations, ambiguousAbbreviations };
}

export function classifyMatch(match, glossary = [], duplicateOrdinal = 1) {
  const drawingPage = match["Drawing Location"]?.match(/\bPage\s+(\d+)/i)?.[1];
  const pageGlossary = drawingPage
    ? glossary.filter((entry) => String(entry.pdf_page_index) === drawingPage)
    : glossary;
  const drawing = classifyRequirement(match["Drawing Requirement"], pageGlossary);
  const specification = classifyRequirement(match["Specification Requirement"], []);
  let classification;

  if (drawing.classification === "ABBREVIATION_DEFINITION") {
    classification = "GLOSSARY_CONTAMINATION";
  } else if (
    ![
      "ACTUAL_CONSTRUCTION_REQUIREMENT",
      "ABBREVIATION_WITHIN_REQUIREMENT",
    ].includes(drawing.classification) ||
    ![
      "ACTUAL_CONSTRUCTION_REQUIREMENT",
      "ABBREVIATION_WITHIN_REQUIREMENT",
    ].includes(specification.classification)
  ) {
    classification = "INSUFFICIENT_REQUIREMENT";
  } else {
    const drawingMaterials = normalizeText(match["Drawing Material"])
      .split(" ")
      .filter((token) => token.length > 2);
    const specificationMaterials = new Set(
      normalizeText(match["Specification Material"])
        .split(" ")
        .filter((token) => token.length > 2),
    );
    classification = drawingMaterials.some((token) => specificationMaterials.has(token))
      ? "NEEDS_HUMAN_VALIDATION"
      : "POSSIBLE_FALSE_MATCH";
  }

  const pairId = `${match["Drawing ID"]} → ${match["Specification ID"]}`;
  return {
    ...match,
    _conflictId: duplicateOrdinal > 1 ? `${pairId} [duplicate ${duplicateOrdinal}]` : pairId,
    _drawingClassification: drawing.classification,
    _specificationClassification: specification.classification,
    _classification: classification,
    _abbreviations: drawing.abbreviations,
    _ambiguousAbbreviations: drawing.ambiguousAbbreviations,
    _cleanedDrawingRequirement:
      drawing.classification === "ACTUAL_CONSTRUCTION_REQUIREMENT" ||
      drawing.classification === "ABBREVIATION_WITHIN_REQUIREMENT"
        ? match["Drawing Requirement"]
        : "",
  };
}

export function classifyMatches(matches, glossary = []) {
  const pairCounts = new Map();
  return matches.map((match) => {
    const pairId = `${match["Drawing ID"]} → ${match["Specification ID"]}`;
    const duplicateOrdinal = (pairCounts.get(pairId) ?? 0) + 1;
    pairCounts.set(pairId, duplicateOrdinal);
    return classifyMatch(match, glossary, duplicateOrdinal);
  });
}

function normalizeEvidenceText(value) {
  return String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

function pageNumber(value) {
  const text = String(value ?? "").trim();
  return text.match(/^\d+$/)?.[0] ?? text.match(/\b(?:PDF\s*)?Page\s*(\d+)\b/i)?.[1] ?? "";
}

export function getSpecificationMapping(match, specifications = []) {
  const specificationId = String(match?.["Specification ID"] ?? "").trim();
  const candidates = specifications instanceof Map
    ? specifications.get(specificationId) ?? []
    : specifications.filter(
        (record) => String(record.ID ?? "").trim() === specificationId,
      );
  if (candidates.length !== 1) {
    return {
      specification: null,
      candidateSpecification: null,
      idStatus: candidates.length > 1 ? "Ambiguous AUTO ID" : "AUTO ID not found",
      evidenceStatus: "Evidence Mapping Pending",
      matchingEvidence: "",
      reason:
        candidates.length > 1
          ? `AUTO ID ${specificationId} occurs more than once in the authoritative file.`
          : `AUTO ID ${specificationId || "(missing)"} is not present in the authoritative file.`,
    };
  }

  const specification = candidates[0];
  const matchText = [
    match["Specification Requirement"],
    match["Specification Evidence"],
  ].map(normalizeEvidenceText).filter(Boolean);
  const sourceText = [
    specification.Requirement,
    specification["Exact Text"],
  ].map(normalizeEvidenceText).filter(Boolean);
  const textMatches = matchText.some((text) => sourceText.includes(text));
  const matchPage = pageNumber(match["Specification Location"]);
  const sourcePage = pageNumber(specification.Location);
  const pageMatches = !matchPage || !sourcePage || matchPage === sourcePage;
  const evidenceMatches = textMatches && pageMatches;
  const reasons = [];
  if (textMatches) reasons.push("match text agrees with the AUTO-ID source text");
  else reasons.push("match text does not exactly agree with the AUTO-ID source text");
  if (matchPage && sourcePage) {
    reasons.push(
      matchPage === sourcePage
        ? `page reference agrees (${sourcePage})`
        : `page references differ (match output ${matchPage}; authoritative source ${sourcePage})`,
    );
  } else {
    reasons.push("a source page comparison is unavailable");
  }

  return {
    specification: evidenceMatches ? specification : null,
    candidateSpecification: specification,
    idStatus: evidenceMatches ? "Verified by ID and source context" : "ID found; source context conflicts",
    evidenceStatus: evidenceMatches ? "Verified" : "Conflicting source context",
    matchingEvidence: evidenceMatches ? "Exact ID, text, and compatible page context" : "",
    reason: reasons.join("; "),
  };
}

export function getVersionedSpecificationMapping(
  match,
  specifications = [],
  matchingSpecificationFingerprint = "",
  sourceSpecificationFingerprint = "",
) {
  if (
    !matchingSpecificationFingerprint ||
    !sourceSpecificationFingerprint ||
    matchingSpecificationFingerprint !== sourceSpecificationFingerprint
  ) {
    return {
      specification: null,
      candidateSpecification: null,
      idStatus: "Specification source version not confirmed",
      evidenceStatus: "Version mapping pending",
      matchingEvidence: "",
      reason: "AUTO IDs are not joined because the matching output and source fingerprints are not confirmed as the same version.",
    };
  }
  return getSpecificationMapping(match, specifications);
}
