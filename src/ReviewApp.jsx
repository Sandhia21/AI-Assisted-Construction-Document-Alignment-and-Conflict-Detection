import { useEffect, useMemo, useRef, useState } from "react";
import { classifyMatches, mapCsvDocument, parseCsvDocument } from "./dataProcessing.js";
import { OPTIONAL_SOURCES, SOURCES } from "./sourceMappings.js";
import {
  buildReviewBackup,
  createExtractionContextMatcher,
  createLegacyReviewKey,
  formatMachineReason,
  getDrawingSheet,
  toCsv,
  validateReview,
  validateReviewBackup,
} from "./reviewModel.js";
import {
  LEGACY_REVIEW_STORAGE_KEY,
  loadReviewDecisions,
  loadUnassignedLegacyDecisions,
  saveReviewDecisions,
} from "./reviewStorage.js";

const REVIEW_STORAGE_KEY = "construction-document-review-drafts-v1";
const PAGE_SIZE = 25;
const DECISIONS = [
  ["confirmed", "Confirmed conflict"],
  ["not-conflict", "Not a conflict"],
  ["duplicate", "Duplicate"],
  ["clarification", "Needs clarification"],
];
const LABELS = ["YES", "NO", "UNCERTAIN"];

function display(value, fallback = "Not supplied") {
  return value == null || String(value).trim() === "" ? fallback : String(value);
}

async function parseExtractedBlocks(bytes) {
  const parsed = parseCsvDocument(new TextDecoder("utf-8").decode(bytes));
  const required = [
    "spec_section", "part", "subsection", "level_a", "level_1", "level_2", "level_3",
    "text", "exact_text", "spec_page", "pdf_page", "block_id", "leaf_depth",
  ];
  const normalizedHeaders = new Set(parsed.headers.map((header) => header.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const missing = required.filter(
    (header) => !normalizedHeaders.has(header.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
  if (missing.length) {
    throw new Error(`The extracted blocks CSV is missing required columns: ${missing.join(", ")}.`);
  }
  if (!parsed.records.length) throw new Error("The extracted blocks CSV contains no records.");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const fingerprint = [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return { records: parsed.records, fingerprint };
}

function safeReadJson(storage, key, fallback) {
  const raw = storage.getItem(key);
  return raw ? JSON.parse(raw) : fallback;
}

function initialStorage() {
  try {
    const saved = loadReviewDecisions();
    const unassigned = loadUnassignedLegacyDecisions();
    const drafts = safeReadJson(window.localStorage, REVIEW_STORAGE_KEY, {});
    if (!drafts || Array.isArray(drafts) || typeof drafts !== "object") {
      throw new Error("Saved review drafts have an invalid format.");
    }
    return {
      saved,
      drafts,
      unassignedCount: Object.keys(unassigned).length,
      error: "",
    };
  } catch (error) {
    console.error("Could not read saved browser reviews.", error);
    return { saved: {}, drafts: {}, unassignedCount: 0, error: error.message };
  }
}

function getLegacyDataset(matches, glossary) {
  const processed = classifyMatches(matches, glossary);
  const provenance = {
    sourceFile: SOURCES.matches.file,
    sourceSheet: "CSV",
    engineVersion: "Legacy snapshot",
    sourceRunDate: "Not supplied",
  };
  return {
    id: "legacy-matches",
    label: "Legacy match snapshot (ID namespace warning)",
    version: SOURCES.matches.file,
    countType: "candidate pairs",
    provenance,
    rows: processed.map((match) => ({
      reviewKey: createLegacyReviewKey(match),
      datasetId: "legacy-matches",
      datasetVersion: SOURCES.matches.file,
      sourceIdentity: `${match["Drawing ID"]} / ${match["Specification ID"]}`,
      drawingIds: [match["Drawing ID"]].filter(Boolean),
      specificationIds: [match["Specification ID"]].filter(Boolean),
      property: match.Property ?? "",
      drawingAssembly: "",
      specificationAssembly: "",
      drawingMaterial: match["Drawing Material"] ?? "",
      specificationMaterial: match["Specification Material"] ?? "",
      drawingValue: "",
      specificationValue: "",
      drawingComparator: "",
      specificationComparator: "",
      similarity: match.Similarity ?? "",
      evidenceScore: "",
      confidence: "",
      assessment: match["Review Status"] || match._classification || "Not supplied",
      reason: "",
      drawingPage: match["Drawing Location"] ?? "",
      specificationPage: match["Specification Location"] ?? "",
      specificationSection: "",
      drawingSheet: "",
      drawingRequirement: match["Drawing Requirement"] ?? "",
      specificationRequirement: match["Specification Requirement"] ?? "",
      drawingSourceText: match["Drawing Evidence"] ?? "",
      specificationSourceText: match["Specification Evidence"] ?? "",
      sourceRecords: [],
      provenance,
      raw: match,
      legacyClassification: match._classification,
      legacyWarning: "AUTO IDs are incompatible with automatic_requirements.csv. Legacy rows are never joined to that file.",
    })),
  };
}

async function fetchCsv(url, mapping, keys = []) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status}).`);
  const document = parseCsvDocument(await response.text());
  const mapped = mapCsvDocument(document, mapping, keys);
  if (mapped.missingRequired.length) {
    throw new Error(`${url}: required columns are missing: ${mapped.missingRequired.join(", ")}.`);
  }
  return mapped.records;
}

function sourceStatus(row, drawingRecords) {
  const ids = row.drawingIds ?? [];
  if (!ids.length) return "no-reference";
  const statuses = ids.map((id) => {
    const source = row.sourceRecords?.find((item) => item.ID === id)?.evidence;
    return source?.imageStatus ?? drawingRecords[id]?.imageStatus ?? "no-reference";
  });
  if (statuses.includes("available")) return "available";
  if (statuses.includes("conflicting-reference")) return "conflicting-reference";
  if (statuses.includes("crop-failed")) return "crop-failed";
  if (statuses.includes("missing-delivered")) return "missing-delivered";
  return "no-reference";
}

function selectDrawingSource(row, id, drawingRecords) {
  return row.sourceRecords?.find((item) => item.ID === id) ?? drawingRecords[id] ?? null;
}

function SourceQuote({ children }) {
  return (
    <blockquote className="source-quote">
      {display(children, "No source text was supplied.")}
    </blockquote>
  );
}

function EvidenceImages({ row, drawingRecords, onZoom }) {
  const [failedImages, setFailedImages] = useState({});
  if (!row.drawingIds?.length) {
    return <p className="crop-fallback">No drawing crop reference was supplied for this row.</p>;
  }
  return (
    <div className="crop-stack">
      {row.drawingIds.map((id) => {
        const source = selectDrawingSource(row, id, drawingRecords);
        const status = source?.imageStatus ?? "no-reference";
        const path = source?.imageUrl;
        const page = source?.["PDF Page"] || source?.["Drawing Page"] || row.drawingPage;
        const sheet = source?.["Drawing Sheet"] || row.drawingSheet;
        const title = `${id}${page ? ` · PDF page ${page}` : ""}${sheet ? ` · sheet ${sheet}` : ""}`;
        const failed = failedImages[id];
        if (status !== "available" || !path || failed) {
          const label = {
            "missing-delivered": "Image is referenced but absent from the delivered archive.",
            "crop-failed": "Crop failed or produced an empty rectangle; source text is retained.",
            "conflicting-reference": "The source record has conflicting crop references; no image was selected.",
            "no-reference": "No crop reference was supplied for this drawing record.",
          }[status] ?? (failed
            ? "The mapped image failed to load in the browser. The source text and crop reference remain available."
            : "Image is unavailable.");
          return (
            <div className="crop-fallback" key={id} role="status">
              <strong>{title}</strong>
              <span>{label}</span>
              {source?.["Crop Image Path"] && <small>Crop path: {source["Crop Image Path"]}</small>}
            </div>
          );
        }
        return (
          <figure className="crop-image-card" key={id}>
            <button className="crop-zoom-button" onClick={() => onZoom({ id: title, url: path })} type="button">
              <img alt={`Drawing evidence crop ${title}`} loading="lazy" onError={() => setFailedImages((current) => ({ ...current, [id]: true }))} src={`${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`} />
            </button>
            <figcaption>
              <span>{title}</span>
              <a href={`${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`} rel="noreferrer" target="_blank">Open full image</a>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function downloadFile(filename, content, mimeType) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function reviewFormFrom(review = {}) {
  return {
    decision: review.decision ?? "",
    reviewer: review.reviewer ?? "",
    sameAssembly: review.sameAssembly ?? "",
    pairLabel: review.pairLabel ?? "",
    discrepancyLabel: review.discrepancyLabel ?? "",
    duplicateOf: review.duplicateOf ?? "",
    supportingSource: review.supportingSource ?? "",
    comment: review.comment ?? "",
    followUp: review.followUp ?? "",
  };
}

function App() {
  const storedState = useMemo(initialStorage, []);
  const [savedReviews, setSavedReviews] = useState(storedState.saved);
  const savedReviewsRef = useRef(storedState.saved);
  savedReviewsRef.current = savedReviews;
  const draftsRef = useRef(storedState.drafts);
  const [unassignedCount] = useState(storedState.unassignedCount);
  const [storageError, setStorageError] = useState(storedState.error);
  const [datasets, setDatasets] = useState([]);
  const [drawingRecords, setDrawingRecords] = useState({});
  const [coverageRecords, setCoverageRecords] = useState([]);
  const [coverageError, setCoverageError] = useState("");
  const [textBlocks, setTextBlocks] = useState([]);
  const [glossaryContextError, setGlossaryContextError] = useState("");
  const [extractionBlocks, setExtractionBlocks] = useState([]);
  const [textBlockError, setTextBlockError] = useState("");
  const [textBlockFingerprint, setTextBlockFingerprint] = useState("");
  const [textBlockFilename, setTextBlockFilename] = useState("");
  const [diagnostics, setDiagnostics] = useState(null);
  const [glossary, setGlossary] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [preparedAt, setPreparedAt] = useState("");
  const [datasetId, setDatasetId] = useState("main-engine");
  const [activeTab, setActiveTab] = useState("queue");
  const [coverageSearch, setCoverageSearch] = useState("");
  const [search, setSearch] = useState("");
  const [humanFilter, setHumanFilter] = useState("all");
  const [assessmentFilter, setAssessmentFilter] = useState("all");
  const [evidenceFilter, setEvidenceFilter] = useState("all");
  const [glossarySearch, setGlossarySearch] = useState("");
  const [selectedAbbreviation, setSelectedAbbreviation] = useState("");
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState(reviewFormFrom());
  const [formOwner, setFormOwner] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [zoomImage, setZoomImage] = useState(null);
  const [restorePreview, setRestorePreview] = useState(null);
  const [restoreError, setRestoreError] = useState("");
  const [downloadMessage, setDownloadMessage] = useState("");

  useEffect(() => {
    let active = true;
    async function loadSources() {
      try {
        const [datasetResponse, evidenceResponse, legacyMatches, terms, blocksResult, coverageResult, extractedResult] = await Promise.all([
          fetch(`${import.meta.env.BASE_URL}data/review-datasets.json`),
          fetch(`${import.meta.env.BASE_URL}data/drawing-evidence.json`),
          fetchCsv(
            `${import.meta.env.BASE_URL}data/${encodeURIComponent(SOURCES.matches.file)}`,
            SOURCES.matches.mappings,
            SOURCES.matches.keyFields,
          ),
          fetchCsv(
            `${import.meta.env.BASE_URL}data/${encodeURIComponent(SOURCES.glossary.file)}`,
            SOURCES.glossary.mappings,
            SOURCES.glossary.keyFields,
          ),
          fetchCsv(
            `${import.meta.env.BASE_URL}${encodeURIComponent(OPTIONAL_SOURCES.textBlocks.file)}`,
            OPTIONAL_SOURCES.textBlocks.mappings,
            OPTIONAL_SOURCES.textBlocks.keyFields,
          ).then((records) => ({ records, error: "" })).catch((error) => {
            console.error("Could not load optional drawing text blocks.", error);
            return { records: [], error: error.message };
          }),
          fetch(`${import.meta.env.BASE_URL}data/coverage-report.json`)
            .then(async (response) => {
              if (!response.ok) throw new Error(`Could not load coverage report (HTTP ${response.status}).`);
              return { records: await response.json(), error: "" };
            })
            .catch((error) => {
              console.error("Could not load optional coverage report.", error);
              return { records: [], error: error.message };
            }),
          fetch(`${import.meta.env.BASE_URL}data/${OPTIONAL_SOURCES.extractedBlocks.file}`)
            .then(async (response) => {
              if (!response.ok) {
                throw new Error(`Could not load optional extracted specification context (HTTP ${response.status}).`);
              }
              return parseExtractedBlocks(await response.arrayBuffer());
            })
            .then((result) => ({
              ...result,
              filename: OPTIONAL_SOURCES.extractedBlocks.file,
              error: "",
            }))
            .catch((error) => {
              console.error("Could not load optional extracted specification context.", error);
              return { records: [], fingerprint: "", filename: "", error: error.message };
            }),
        ]);
        if (!datasetResponse.ok) throw new Error(`Could not load prepared review datasets (HTTP ${datasetResponse.status}).`);
        if (!evidenceResponse.ok) throw new Error(`Could not load prepared drawing evidence (HTTP ${evidenceResponse.status}).`);
        const prepared = await datasetResponse.json();
        const evidence = await evidenceResponse.json();
        const legacyDataset = getLegacyDataset(legacyMatches, terms);
        if (!active) return;
        setDatasets([...prepared.datasets, legacyDataset]);
        setDrawingRecords(evidence.byId ?? {});
        setDiagnostics({ prepared: prepared.diagnostics, evidence });
        setGlossary(terms);
        setTextBlocks(blocksResult.records);
        setGlossaryContextError(blocksResult.error);
        setExtractionBlocks(extractedResult.records);
        setTextBlockFingerprint(extractedResult.fingerprint);
        setTextBlockFilename(extractedResult.filename);
        setTextBlockError(extractedResult.error);
        setCoverageRecords(coverageResult.records);
        setCoverageError(coverageResult.error);
        setPreparedAt(prepared.preparedAt ?? "");
      } catch (error) {
        console.error("Could not initialize the review dashboard.", error);
        if (active) setLoadError(error.message);
      }
    }
    loadSources();
    return () => {
      active = false;
    };
  }, []);

  const dataset = datasets.find((item) => item.id === datasetId) ?? datasets[0];
  const rows = dataset?.rows ?? [];
  const selectedRow = rows.find((row) => row.reviewKey === selectedId);
  const selectedReviewKey = selectedRow?.reviewKey;
  const selectedReview = selectedRow ? savedReviews[selectedRow.reviewKey] : null;

  useEffect(() => {
    setPage(0);
    setSelectedId("");
    setFormOwner("");
    setForm(reviewFormFrom());
    setFormMessage("");
  }, [datasetId]);

  useEffect(() => {
    if (!selectedReviewKey) {
      setFormOwner("");
      setForm(reviewFormFrom());
      return;
    }
    const review = savedReviewsRef.current[selectedReviewKey];
    const draft = draftsRef.current[selectedReviewKey];
    setForm(reviewFormFrom(draft ?? review));
    setFormOwner(selectedReviewKey);
    setFormMessage("");
  }, [selectedReviewKey]);

  useEffect(() => {
    if (!selectedReviewKey || formOwner !== selectedReviewKey) return;
    const isBlank = Object.values(form).every((value) => !String(value ?? "").trim());
    try {
      const next = { ...draftsRef.current };
      const savedForm = reviewFormFrom(savedReviewsRef.current[selectedReviewKey]);
      const matchesSaved = JSON.stringify(form) === JSON.stringify(savedForm);
      if (isBlank || matchesSaved) delete next[selectedReviewKey];
      else next[selectedReviewKey] = form;
      window.localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(next));
      draftsRef.current = next;
      setStorageError("");
    } catch (error) {
      console.error("Could not save review draft in this browser.", error);
      setStorageError(`Draft could not be saved on this browser: ${error.message}`);
    }
  }, [form, formOwner, selectedReviewKey]);

  useEffect(() => {
    if (selectedId) {
      document.getElementById("match-detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [selectedId]);

  const rowsWithReviewStatus = useMemo(
    () => rows.map((row) => ({ ...row, review: savedReviews[row.reviewKey] })),
    [rows, savedReviews],
  );
  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rowsWithReviewStatus.filter((row) => {
      const matchesHuman =
        humanFilter === "all" ||
        (humanFilter === "pending" && !row.review) ||
        (humanFilter === "reviewed" && Boolean(row.review)) ||
        row.review?.decision === humanFilter;
      const matchesAssessment =
        assessmentFilter === "all" ||
        String(row.assessment ?? "").toLowerCase() === assessmentFilter.toLowerCase();
      const matchesEvidence =
        evidenceFilter === "all" || sourceStatus(row, drawingRecords) === evidenceFilter;
      const searchable = [
        row.sourceIdentity,
        row.drawingIds?.join(" "),
        row.specificationIds?.join(" "),
        row.property,
        row.drawingRequirement,
        row.specificationRequirement,
        row.assessment,
        row.reason,
      ].join(" ").toLowerCase();
      return matchesHuman && matchesAssessment && matchesEvidence && searchable.includes(query);
    });
  }, [rowsWithReviewStatus, humanFilter, assessmentFilter, evidenceFilter, search, drawingRecords]);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const visibleRows = filteredRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selectedIndex = filteredRows.findIndex((row) => row.reviewKey === selectedId);

  useEffect(() => {
    if (page >= pageCount) setPage(Math.max(0, pageCount - 1));
  }, [page, pageCount]);

  const assessmentOptions = [...new Set(rows.map((row) => row.assessment).filter(Boolean))];
  const uniqueDrawingIds = new Set(rows.flatMap((row) => row.drawingIds ?? [])).size;
  const comparisonCount = rows.reduce((total, row) => total + (row.comparisonCount ?? 1), 0);
  const extractionContextMatcher = useMemo(
    () => createExtractionContextMatcher(extractionBlocks),
    [extractionBlocks],
  );
  const extractionCoverage = useMemo(() => {
    if (!extractionBlocks.length) return 0;
    return rows.filter((row) => extractionContextMatcher(row).status === "verified").length;
  }, [rows, extractionBlocks.length, extractionContextMatcher]);
  const selectedSourceContext = selectedRow && extractionBlocks.length
    ? extractionContextMatcher(selectedRow)
    : null;
  const counts = {
    pending: rows.filter((row) => !savedReviews[row.reviewKey]).length,
    confirmed: rows.filter((row) => savedReviews[row.reviewKey]?.decision === "confirmed").length,
    rejected: rows.filter((row) => savedReviews[row.reviewKey]?.decision === "not-conflict").length,
    duplicate: rows.filter((row) => savedReviews[row.reviewKey]?.decision === "duplicate").length,
    clarification: rows.filter((row) => savedReviews[row.reviewKey]?.decision === "clarification").length,
    imageAvailable: rows.filter((row) => sourceStatus(row, drawingRecords) === "available").length,
    imageMissing: rows.filter((row) => sourceStatus(row, drawingRecords) === "missing-delivered").length,
  };

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function importExtractedBlocks(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setTextBlockError("");
    try {
      const bytes = await file.arrayBuffer();
      const result = await parseExtractedBlocks(bytes);
      setExtractionBlocks(result.records);
      setTextBlockFingerprint(result.fingerprint);
      setTextBlockFilename(file.name);
      setTextBlockError("");
      setDownloadMessage(
        `Loaded ${result.records.length} extracted blocks as a separate source version (SHA-256 ${result.fingerprint.slice(0, 16)}…). No AUTO ID or row-position join was performed.`,
      );
    } catch (error) {
      console.error(`Could not import extracted source context from ${file.name}.`, error);
      setTextBlockError(error.message);
    } finally {
      event.target.value = "";
    }
  }

  function openReview(row) {
    setSelectedId(row.reviewKey);
    setFormMessage("");
  }

  function closeReview() {
    setSelectedId("");
    setFormMessage("");
  }

  function persistReviews(next) {
    try {
      saveReviewDecisions(next);
      setSavedReviews(next);
      setStorageError("");
      return true;
    } catch (error) {
      console.error("Could not save human review.", error);
      setStorageError(`Review could not be saved on this browser: ${error.message}`);
      return false;
    }
  }

  function saveReview(event) {
    event.preventDefault();
    if (!selectedRow || !dataset) return;
    const validationMessage = validateReview(form, rows, selectedRow.reviewKey, selectedRow);
    if (validationMessage) {
      setFormMessage(validationMessage);
      return;
    }
    const previous = savedReviews[selectedRow.reviewKey];
    const reviewedAt = new Date().toISOString();
    const entry = {
      ...form,
      reviewer: form.reviewer.trim(),
      supportingSource: form.supportingSource.trim(),
      comment: form.comment.trim(),
      datasetId: dataset.id,
      datasetVersion: dataset.version,
      reviewKey: selectedRow.reviewKey,
      sourceIdentity: selectedRow.sourceIdentity,
      sourceIds: {
        drawing: selectedRow.drawingIds,
        specification: selectedRow.specificationIds,
      },
      property: selectedRow.property,
      provenance: selectedRow.provenance,
      sourceSnapshot: {
        drawingRequirement: selectedRow.drawingRequirement,
        specificationRequirement: selectedRow.specificationRequirement,
        drawingPage: selectedRow.drawingPage,
        specificationPage: selectedRow.specificationPage,
        machineAssessment: selectedRow.assessment,
        machineReason: selectedRow.reason,
        drawingSourceText: selectedRow.drawingSourceText,
        specificationSourceText: selectedRow.specificationSourceText,
        drawingSheet: selectedRow.drawingSheet,
        property: selectedRow.property,
      },
      createdAt: previous?.createdAt ?? reviewedAt,
      reviewedAt,
      auditHistory: [
        ...(previous?.auditHistory ?? []),
        {
          ...form,
          reviewedAt,
          reviewer: form.reviewer.trim(),
          machineAssessment: selectedRow.assessment,
        },
      ],
    };
    const next = { ...savedReviews, [selectedRow.reviewKey]: entry };
    if (!persistReviews(next)) {
      setFormMessage("The review was not saved. See the browser storage error above.");
      return;
    }
    const nextDrafts = { ...draftsRef.current };
    delete nextDrafts[selectedRow.reviewKey];
    try {
      window.localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(nextDrafts));
      draftsRef.current = nextDrafts;
    } catch (error) {
      console.error("Could not clear the saved review draft.", error);
      setStorageError(`Review saved, but its draft could not be cleared: ${error.message}`);
    }
    setFormMessage(`Saved on this browser at ${new Date(reviewedAt).toLocaleString()}.`);
    const submitter = event.nativeEvent.submitter;
    if (submitter?.value === "next") {
      const index = filteredRows.findIndex((row) => row.reviewKey === selectedRow.reviewKey);
      const nextRow = filteredRows[index + 1];
      if (nextRow) setSelectedId(nextRow.reviewKey);
    }
  }

  function buildExportRows(sourceRows) {
    const headers = [
      "Dataset ID", "Dataset Version", "Source File", "Source Sheet", "Source Identity",
      "Drawing IDs", "Drawing Pages", "Drawing Sheet", "Specification IDs", "Specification Pages",
      "Specification Section", "Property", "Drawing Assembly", "Specification Assembly",
      "Drawing Material", "Specification Material", "Drawing Value", "Specification Value",
      "Drawing Comparator", "Specification Comparator", "Similarity", "Evidence Score",
      "Confidence", "Machine Assessment", "Machine Reason", "Validation Audit", "Source Workbook Review Fields",
      "Original Drawing Requirement", "Original Specification Requirement", "Drawing Source Text",
      "Specification Source Text", "Image Availability", "Human Decision", "Same Assembly",
      "Reviewer Pair Label", "Reviewer Discrepancy Label", "Duplicate Of", "Supporting Source",
      "Reviewer Comments", "Reviewer", "Created At", "Reviewed At", "Review History JSON",
    ];
    const values = sourceRows.map(({ row, sourceDataset }) => {
      const review = savedReviews[row.reviewKey] ?? {};
      return [
        sourceDataset.id, sourceDataset.version, row.provenance?.sourceFile, row.provenance?.sourceSheet,
        row.sourceIdentity, row.drawingIds?.join("; "), row.drawingPage, getDrawingSheet(row, drawingRecords),
        row.specificationIds?.join("; "), row.specificationPage, row.specificationSection,
        row.property, row.drawingAssembly, row.specificationAssembly, row.drawingMaterial,
        row.specificationMaterial, row.drawingValue, row.specificationValue, row.drawingComparator,
        row.specificationComparator, row.similarity, row.evidenceScore, row.confidence,
        row.assessment, row.reason, row.validationAudit, JSON.stringify(row.humanReviewSource ?? {}), row.drawingRequirement,
        row.specificationRequirement, row.drawingSourceText, row.specificationSourceText,
        sourceStatus(row, drawingRecords), review.decision, review.sameAssembly, review.pairLabel,
        review.discrepancyLabel, review.duplicateOf, review.supportingSource, review.comment,
        review.reviewer, review.createdAt, review.reviewedAt,
        JSON.stringify(review.auditHistory ?? []),
      ];
    });
    return { headers, values };
  }

  function exportCsv(sourceRows, filename) {
    if (!sourceRows.length) return;
    const { headers, values } = buildExportRows(sourceRows);
    downloadFile(filename, `\uFEFF${toCsv(values, headers)}`, "text/csv;charset=utf-8");
    setDownloadMessage(`Exported ${sourceRows.length} rows to ${filename}.`);
  }

  function exportBackup() {
    if (!dataset) return;
    const backup = buildReviewBackup(dataset, savedReviews);
    downloadFile(
      `${dataset.id}-${dataset.version}-review-backup.json`,
      JSON.stringify(backup, null, 2),
      "application/json",
    );
    setDownloadMessage(`Exported a versioned backup for ${dataset.label}.`);
  }

  async function inspectBackup(event) {
    const file = event.target.files?.[0];
    if (!file || !dataset) return;
    setRestoreError("");
    setRestorePreview(null);
    try {
      const backup = validateReviewBackup(JSON.parse(await file.text()), dataset, rows);
      const incoming = backup.reviews;
      const collisions = incoming.filter((review) => savedReviews[review.reviewKey]).length;
      setRestorePreview({ backup, incoming, collisions, filename: file.name });
    } catch (error) {
      console.error("Could not validate review backup.", error);
      setRestoreError(error.message);
    } finally {
      event.target.value = "";
    }
  }

  function restoreBackup(overwrite) {
    if (!restorePreview) return;
    const next = { ...savedReviews };
    const acceptedKeys = new Set();
    for (const review of restorePreview.incoming) {
      if (overwrite || !next[review.reviewKey]) {
        next[review.reviewKey] = review;
        acceptedKeys.add(review.reviewKey);
      }
    }
    const restoresCurrent = selectedId && acceptedKeys.has(selectedId);
    if (restoresCurrent) {
      const savedForm = reviewFormFrom(savedReviews[selectedId]);
      const hasUnsavedChanges =
        JSON.stringify(form) !== JSON.stringify(savedForm) ||
        Object.hasOwn(draftsRef.current, selectedId);
      if (
        hasUnsavedChanges &&
        !window.confirm(
          "Restoring this finding will replace its current unsaved draft and displayed form values. Continue?",
        )
      ) {
        return;
      }
    }
    if (persistReviews(next)) {
      const nextDrafts = { ...draftsRef.current };
      for (const key of acceptedKeys) delete nextDrafts[key];
      try {
        window.localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(nextDrafts));
        draftsRef.current = nextDrafts;
      } catch (error) {
        console.error("Could not clear restored review drafts.", error);
        setStorageError(`Reviews restored, but drafts could not be cleared: ${error.message}`);
      }
      if (restoresCurrent) {
        setForm(reviewFormFrom(next[selectedId]));
        setFormOwner(selectedId);
        setFormMessage("The open review was refreshed from the restored backup.");
      }
      setRestorePreview(null);
      setDownloadMessage(
        `Restored ${acceptedKeys.size} reviews from ${restorePreview.filename}.`,
      );
    }
  }

  const glossaryRows = glossary.filter((row) =>
    [row.abbrev, row.expansion, row.pdf_page_index, row.entity_type]
      .join(" ").toLowerCase().includes(glossarySearch.trim().toLowerCase()),
  );
  const selectedAbbreviationEntry = glossary.find((row) => row._recordKey === selectedAbbreviation);
  const glossaryContext = selectedAbbreviationEntry
    ? textBlocks.filter((block) => {
        if (block.pdf_page_index !== selectedAbbreviationEntry.pdf_page_index) return false;
        const escaped = String(selectedAbbreviationEntry.abbrev).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|[^A-Z0-9])${escaped}(?![A-Z0-9])`, "i").test(block.text ?? "");
      })
    : [];

  return (
    <main className="app-shell review-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">R&amp;O</div>
          <div><p className="eyebrow">Construction document review</p><h1>MCSD APEX Center</h1></div>
        </div>
        <div className="project-meta">
      <span className="project-tag">Murray City School District</span>
      <label className="header-dataset-control">
        <span className="sr-only">Review dataset</span>
        <select aria-label="Review dataset" disabled={!datasets.length} onChange={(event) => setDatasetId(event.target.value)} value={dataset?.id ?? datasetId}>
          {datasets.map((item) => <option key={item.id} value={item.id}>{item.label} · {item.rows.length}</option>)}
        </select>
      </label>
        </div>
      </header>

      <section className="review-hero">
        <div>
          <p className="eyebrow">Alignment &amp; conflict detection</p>
          <h2>Review the evidence. Record the human decision.</h2>
        </div>
        <div className="hero-actions">
          <button className="button button-secondary" disabled={!datasets.length} onClick={() => exportCsv(datasets.flatMap((sourceDataset) => sourceDataset.rows.map((row) => ({ row, sourceDataset }))), "all-reviews.csv")} type="button">Export all reviews</button>
          <button className="button button-primary" disabled={!dataset} onClick={() => exportCsv(filteredRows.map((row) => ({ row, sourceDataset: dataset })), "filtered-review-view.csv")} type="button">Export filtered view</button>
        </div>
      </section>

      {storageError && <p className="review-alert" role="alert">{storageError}</p>}
      {unassignedCount > 0 && (
        <p className="review-warning" role="status">
          {unassignedCount} review(s) from the previous storage format are preserved under “{LEGACY_REVIEW_STORAGE_KEY}” but have no dataset identity. They have not been reassigned.
        </p>
      )}
      {loadError && <p className="review-alert" role="alert">Dashboard data could not be loaded: {loadError}</p>}

      {dataset && (
        <>
          <section aria-label="Dataset and human review summary" className="review-overview">
            <div className="review-stats-grid">
              <article className="stat-card"><span className="stat-label">Total findings</span><strong>{rows.length}</strong><span className="stat-hint">{dataset.countType}</span></article>
              <article className="stat-card human-stat"><span className="stat-label">Pending human review</span><strong>{counts.pending}</strong><span className="stat-hint">No saved human decision</span></article>
              <article className="stat-card human-stat"><span className="stat-label">Reviewed</span><strong>{rows.length - counts.pending}</strong><span className="stat-hint">Saved human decisions</span></article>
              <article className="stat-card human-stat"><span className="stat-label">Confirmed conflicts</span><strong>{counts.confirmed}</strong><span className="stat-hint">Human decisions only</span></article>
            </div>
            <div aria-label="Additional review and evidence counts" className="status-strip">
              <span>{dataset.id === "roof-simplified" ? `${rows.length} grouped findings` : `${rows.length} candidate pairs`}</span>
              <span>{comparisonCount} source comparisons</span>
              <span>{uniqueDrawingIds} unique drawing IDs</span>
              <span>{counts.rejected} not a conflict</span>
              <span>{counts.duplicate} duplicates</span>
              <span>{counts.clarification} clarification requests</span>
              <span>{counts.imageAvailable} rows with images</span>
              <span>{counts.imageMissing} referenced images missing</span>
            </div>
          </section>

          <nav aria-label="Dashboard sections" className="tab-row review-tabs">
            <button aria-pressed={activeTab === "queue"} className={activeTab === "queue" ? "tab active" : "tab"} onClick={() => setActiveTab("queue")} type="button">Review queue <span>{rows.length}</span></button>
            <button aria-pressed={activeTab === "glossary"} className={activeTab === "glossary" ? "tab active" : "tab"} onClick={() => setActiveTab("glossary")} type="button">Abbreviation glossary <span>{glossary.length}</span></button>
            <button aria-pressed={activeTab === "coverage"} className={activeTab === "coverage" ? "tab active" : "tab"} onClick={() => setActiveTab("coverage")} type="button">Coverage <span>{coverageRecords.length || "—"}</span></button>
            <span className="tab-spacer" />
            <span className="data-status">Source run date: {display(dataset.provenance?.sourceRunDate)} · Prepared/imported: {display(preparedAt)}</span>
          </nav>

          {activeTab === "queue" ? (
            <div className="content-stack">
              {!selectedRow && (
                <>
              {dataset.id === "legacy-matches" && <aside className="review-warning"><strong>Legacy namespace warning.</strong> AUTO IDs in this snapshot are not compatible with automatic_requirements.csv. The displayed requirement and evidence remain the legacy row’s original text; no specification join is performed.</aside>}
              <section aria-labelledby="queue-title" className="panel queue-panel">
                <div className="panel-heading">
                  <div><p className="eyebrow">Estimator-owned decisions</p><h3 id="queue-title">{dataset.label}</h3></div>
                  <span className="record-count">{filteredRows.length} of {rows.length} records</span>
                </div>
                <div className="review-filters">
                  <label className="search-control"><span className="sr-only">Search findings</span><span aria-hidden="true" className="search-icon">⌕</span><input onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search IDs, property, source text…" type="search" value={search} /></label>
                  <label className="filter-control"><span>Human status</span><select onChange={(event) => { setHumanFilter(event.target.value); setPage(0); }} value={humanFilter}><option value="all">All reviews</option><option value="pending">Pending</option><option value="reviewed">Reviewed</option><option value="confirmed">Confirmed conflict</option><option value="not-conflict">Not a conflict</option><option value="duplicate">Duplicate</option><option value="clarification">Needs clarification</option></select></label>
                  <label className="filter-control"><span>Engine assessment</span><select onChange={(event) => { setAssessmentFilter(event.target.value); setPage(0); }} value={assessmentFilter}><option value="all">All assessments</option>{assessmentOptions.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
                  <label className="filter-control"><span>Drawing image</span><select onChange={(event) => { setEvidenceFilter(event.target.value); setPage(0); }} value={evidenceFilter}><option value="all">Any availability</option><option value="available">Image available</option><option value="missing-delivered">Missing from archive</option><option value="crop-failed">Crop failed</option><option value="conflicting-reference">Conflicting references</option><option value="no-reference">No reference</option></select></label>
                </div>
                <div className="table-scroll">
                  <table className="match-table review-table">
                    <thead><tr><th>Finding / source IDs</th><th>Drawing evidence</th><th>Specification evidence</th><th>Automated assessment</th><th>Human review</th><th>Image</th><th>Action</th></tr></thead>
                    <tbody>
                      {visibleRows.map((row) => (
                        <tr className={selectedId === row.reviewKey ? "selected-row" : ""} key={row.reviewKey}>
                          <td className="id-cell"><strong>{row.sourceIdentity || row.drawingIds.join("; ")}</strong><span>{row.drawingIds.join("; ") || "No drawing ID"} ↔ {row.specificationIds.join("; ") || "No specification ID"}</span><small>{row.property || row.provenance?.sourceFile}</small></td>
                          <td>{row.drawingMaterial?.trim() && <strong>{row.drawingMaterial}</strong>}<p title={row.drawingRequirement}>{display(row.drawingRequirement)}</p><small>{getDrawingSheet(row, drawingRecords) ? `Sheet ${getDrawingSheet(row, drawingRecords)} · ` : ""}Page {display(row.drawingPage)}</small></td>
                          <td>{row.specificationMaterial?.trim() && <strong>{row.specificationMaterial}</strong>}<p title={row.specificationRequirement}>{display(row.specificationRequirement)}</p><small>{row.specificationSection ? `Section ${row.specificationSection} · ` : ""}Page {display(row.specificationPage)}</small></td>
                          <td><span className="classification-pill">{display(row.assessment)}</span><p>{display(formatMachineReason(row.reason), "No machine rationale supplied.")}</p>{row.reason && <details className="machine-reason-details"><summary>Original machine reason</summary><code>{row.reason}</code></details>}</td>
                          <td><span className={`decision-pill ${row.review ? "reviewed" : ""}`}>{row.review ? DECISIONS.find(([id]) => id === row.review.decision)?.[1] : "Pending review"}</span><small>{row.review ? `Saved ${new Date(row.review.reviewedAt).toLocaleDateString()}` : "Not a machine label"}</small></td>
                          <td><span className={`evidence-state ${sourceStatus(row, drawingRecords)}`}>{sourceStatus(row, drawingRecords).replaceAll("-", " ")}</span></td>
                          <td><button className="text-button" onClick={() => openReview(row)} type="button">{row.review ? "Reopen / edit" : "Review"}</button></td>
                        </tr>
                      ))}
                      {!visibleRows.length && <tr><td className="empty-cell" colSpan="7">{loadError || "No records match these filters."}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="queue-footer">
                  <span>Automated assessments, similarity, confidence, and evidence scores are not human decisions or verified probabilities.</span>
                  <div className="pagination"><button className="button button-secondary" disabled={page === 0} onClick={() => setPage((value) => value - 1)} type="button">Previous</button><span>Page {page + 1} of {pageCount}</span><button className="button button-secondary" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => value + 1)} type="button">Next</button></div>
                </div>
              </section>
              <details className="panel data-diagnostics">
                <summary>Source and import diagnostics</summary>
                <div className="source-context-import">
                  <div>
                    <strong>Optional extracted specification context</strong>
                    <p>
                      {extractionBlocks.length
                      ? `${textBlockFilename} · ${extractionBlocks.length} rows · ${extractionCoverage} of ${rows.length} findings have a unique verified match · extraction version SHA-256 ${textBlockFingerprint}`
                        : "No extracted_blocks.csv is bundled. Upload it to verify exact text, section, and PDF-page context; current findings remain unchanged."}
                    </p>
                    <label className="button button-secondary file-picker">
                      Import extracted_blocks.csv
                      <input accept=".csv,text/csv" onChange={importExtractedBlocks} type="file" />
                    </label>
                    {textBlockError && <p className="review-alert" role="alert">{textBlockError}</p>}
                  </div>
                </div>
                <div className="diagnostic-grid">
                  <div><strong>Candidate Decisions</strong><span>{diagnostics?.prepared?.candidateDecisions ?? "Not loaded"} rows · {JSON.stringify(diagnostics?.prepared?.candidateDecisionLabels ?? {})}</span></div>
                  <div><strong>Simplified review</strong><span>{diagnostics?.prepared?.simplifiedFindingCount ?? "Not loaded"} grouped findings · {diagnostics?.prepared?.simplifiedComparisonCount ?? "Not loaded"} drawing/specification comparisons</span></div>
                  <div><strong>Drawing source</strong><span>{diagnostics?.prepared?.drawingRecordCount ?? "Not loaded"} CSV rows · {diagnostics?.prepared?.uniqueDrawingSourceIds ?? "Not loaded"} unique IDs · {diagnostics?.prepared?.cropAuditRecordCount ?? "Not loaded"} crop-audit rows</span></div>
                  <div><strong>Crop delivery</strong><span>{diagnostics?.evidence?.manifestRecordCount ?? "Not loaded"} manifest entries · {JSON.stringify(diagnostics?.evidence?.manifestStatusCounts ?? {})} · {diagnostics?.evidence?.archiveImageCount ?? "Not loaded"} delivered archive images</span></div>
                  <div><strong>Image availability</strong><span>{JSON.stringify(diagnostics?.evidence?.imageStatusCounts ?? {})}</span></div>
                  <div><strong>Import time</strong><span>{display(preparedAt)}</span></div>
                  <div><strong>Current source version</strong><span>{dataset.provenance?.sourceFile} · {dataset.provenance?.sourceSheet} · {display(dataset.provenance?.engineVersion)}</span></div>
                  <div><strong>Coverage export</strong><span>{coverageError || `${coverageRecords.length} rows`}</span></div>
                </div>
              </details>
                </>
              )}

              {selectedRow && (
                <section aria-labelledby="detail-title" className="detail-section" id="match-detail">
                  <div className="detail-heading">
                    <div><p className="eyebrow">Source evidence · {dataset.label}</p><h3 id="detail-title">{selectedRow.sourceIdentity} <span>·</span> {selectedRow.property || "Review"}</h3><p className="conflict-id-line">{selectedRow.reviewKey} · {selectedRow.provenance?.sourceFile} · {selectedRow.provenance?.sourceSheet}</p></div>
                    <div className="detail-heading-actions"><span className="classification-pill">{display(selectedRow.assessment)}</span><button className="button button-secondary close-review-button" onClick={closeReview} type="button">Back to queue</button></div>
                  </div>
                  <div className="finding-nav">
                    <button className="button button-secondary" disabled={selectedIndex <= 0} onClick={() => setSelectedId(filteredRows[selectedIndex - 1]?.reviewKey ?? "")} type="button">Previous finding</button>
                    <span>Finding {selectedIndex + 1} of {filteredRows.length} · current filters retained</span>
                    <button className="button button-secondary" disabled={selectedIndex < 0 || selectedIndex >= filteredRows.length - 1} onClick={() => setSelectedId(filteredRows[selectedIndex + 1]?.reviewKey ?? "")} type="button">Next finding</button>
                  </div>

                  <div className="evidence-grid">
                    <article className="panel evidence-panel">
                      <div className="evidence-heading"><span className="evidence-indicator drawing-indicator" /><div><p className="eyebrow">Source evidence</p><h4>Drawing</h4></div></div>
                      <dl className="evidence-list">
                        <div className="evidence-value"><dt>Drawing ID(s)</dt><dd>{display(selectedRow.drawingIds.join("; "))}</dd></div>
                        <div className="evidence-value"><dt>PDF page(s)</dt><dd>{display(selectedRow.drawingPage)}</dd></div>
                        <div className="evidence-value"><dt>Sheet</dt><dd>{display(getDrawingSheet(selectedRow, drawingRecords))}</dd></div>
                        <div className="evidence-value"><dt>Assembly / material</dt><dd>{[selectedRow.drawingAssembly, selectedRow.drawingMaterial].filter(Boolean).join(" · ") || "Not supplied"}</dd></div>
                        <div className="evidence-value"><dt>Value / comparator</dt><dd>{[selectedRow.drawingValue, selectedRow.drawingComparator].filter(Boolean).join(" · ") || "Not supplied"}</dd></div>
                        <div className="evidence-value"><dt>Source record</dt><dd>{display(selectedRow.provenance?.sourceFile)} · {display(selectedRow.provenance?.sourceSheet)}</dd></div>
                      </dl>
                      <h5 className="quote-label">Original drawing requirement</h5><SourceQuote>{selectedRow.drawingRequirement}</SourceQuote>
                      <h5 className="quote-label">Original extracted drawing source text</h5><SourceQuote>{selectedRow.drawingSourceText}</SourceQuote>
                      <h5 className="quote-label">Evidence crops</h5><EvidenceImages drawingRecords={drawingRecords} onZoom={setZoomImage} row={selectedRow} />
                      {selectedRow.sourceRecords?.length > 0 && <details className="source-record-details"><summary>All associated drawing source records ({selectedRow.sourceRecords.length})</summary>{selectedRow.sourceRecords.map((record) => <article key={record.ID}><h5>{record.ID} · Sheet {display(record["Drawing Sheet"])} · PDF page {display(record["PDF Page"])}</h5><SourceQuote>{record["Source Text"] || record.Requirement}</SourceQuote></article>)}</details>}
                    </article>
                    <article className="panel evidence-panel">
                      <div className="evidence-heading"><span className="evidence-indicator specification-indicator" /><div><p className="eyebrow">Source evidence</p><h4>Specification</h4></div></div>
                      <dl className="evidence-list">
                        <div className="evidence-value"><dt>Specification ID(s)</dt><dd>{display(selectedRow.specificationIds.join("; "))}</dd></div>
                        <div className="evidence-value"><dt>PDF page(s)</dt><dd>{display(selectedRow.specificationPage)}</dd></div>
                        <div className="evidence-value"><dt>Section</dt><dd>{display(selectedRow.specificationSection)}</dd></div>
                        <div className="evidence-value"><dt>Specification name</dt><dd>{display(selectedRow.raw?.["Specification Name"])}</dd></div>
                        <div className="evidence-value"><dt>Assembly / material</dt><dd>{[selectedRow.specificationAssembly, selectedRow.specificationMaterial].filter(Boolean).join(" · ") || "Not supplied"}</dd></div>
                        <div className="evidence-value"><dt>Value / comparator</dt><dd>{[selectedRow.specificationValue, selectedRow.specificationComparator].filter(Boolean).join(" · ") || "Not supplied"}</dd></div>
                      </dl>
                      <h5 className="quote-label">Original specification requirement</h5><SourceQuote>{selectedRow.specificationRequirement}</SourceQuote>
                      <h5 className="quote-label">Original specification source text</h5><SourceQuote>{selectedRow.specificationSourceText}</SourceQuote>
                      <details className="source-context-details">
                        <summary>Extracted specification source context</summary>
                        {!extractionBlocks.length ? (
                          <p className="context-unavailable">Context unavailable. Upload the matching extracted_blocks.csv in Source and import diagnostics. Extraction text is cleaned; it is not untouched PDF text.</p>
                        ) : selectedSourceContext?.status === "verified" ? (
                          <div className="extracted-context">
                            <p className="context-match-status">{selectedSourceContext.reason} · extracted source version {textBlockFingerprint ? textBlockFingerprint.slice(0, 16) : "bundled CSV"}…</p>
                            <dl className="evidence-list">
                              <div className="evidence-value"><dt>Section</dt><dd>{display(selectedSourceContext.record.spec_section)}</dd></div>
                              <div className="evidence-value"><dt>Part</dt><dd>{display(selectedSourceContext.record.part)}</dd></div>
                              <div className="evidence-value"><dt>Subsection</dt><dd>{display(selectedSourceContext.record.subsection)}</dd></div>
                              <div className="evidence-value"><dt>Parent clauses</dt><dd>{["level_a", "level_1", "level_2", "level_3"].map((key) => selectedSourceContext.record[key]).filter(Boolean).join("\n") || "Not supplied"}</dd></div>
                              <div className="evidence-value"><dt>Printed specification page</dt><dd>{display(selectedSourceContext.record.spec_page)}</dd></div>
                              <div className="evidence-value"><dt>PDF page</dt><dd>{display(selectedSourceContext.record.pdf_page)}</dd></div>
                              <div className="evidence-value"><dt>Leaf text</dt><dd>{display(selectedSourceContext.record.text)}</dd></div>
                              <div className="evidence-value"><dt>Block / coordinates</dt><dd>Block {display(selectedSourceContext.record.block_id)} · {["x0", "y0", "x1", "y1"].map((key) => `${key} ${display(selectedSourceContext.record[key])}`).join(" · ")}</dd></div>
                            </dl>
                            <p className="privacy-note">This is extracted, cleaned source text. It is not verbatim PDF text. The relationship was verified by exact text, section, and PDF page—not AUTO ID, BLOCK ID, or row position.</p>
                          </div>
                        ) : (
                          <p className="context-unavailable">Context unavailable: {selectedSourceContext?.reason ?? "No verified source context."}</p>
                        )}
                      </details>
                      {selectedRow.raw?.comparisons?.length > 1 && <details className="source-record-details" open><summary>All specification comparison rows ({selectedRow.raw.comparisons.length})</summary>{selectedRow.raw.comparisons.map((item, index) => <article key={`${item["Specification ID"]}-${index}`}><h5>{item["Specification ID"]} · page {display(item["Specification Page"])}</h5><SourceQuote>{item["Specification Requirement"]}</SourceQuote><p>{display(item.Reason)}</p></article>)}</details>}
                    </article>
                  </div>

                  <article className="panel machine-panel">
                    <div className="panel-heading"><div><p className="eyebrow">Machine outputs · separate from review</p><h4>Automated assessment</h4></div><span className="similarity-badge">Similarity {display(selectedRow.similarity)}</span></div>
                    <dl className="summary-grid">
                      <div className="evidence-value"><dt>Assessment</dt><dd>{display(selectedRow.assessment)}</dd></div>
                      <div className="evidence-value"><dt>Reason</dt><dd>{display(formatMachineReason(selectedRow.reason))}</dd></div>
                      {selectedRow.reason && <details className="machine-reason-details"><summary>Original machine reason</summary><code>{selectedRow.reason}</code></details>}
                      <div className="evidence-value"><dt>Evidence score</dt><dd>{display(selectedRow.evidenceScore)}</dd></div>
                      <div className="evidence-value"><dt>Confidence</dt><dd>{display(selectedRow.confidence)}</dd></div>
                      <div className="evidence-value"><dt>Preliminary Validation Audit</dt><dd>{display(selectedRow.validationAudit)}</dd></div>
                      {Object.keys(selectedRow.humanReviewSource ?? {}).length > 0 && <div className="evidence-value"><dt>Source workbook Human Review (preliminary)</dt><dd>{Object.entries(selectedRow.humanReviewSource).filter(([key]) => key !== "Finding" && key !== "Drawing ID" && key !== "Specification ID").map(([key, value]) => `${key}: ${display(value)}`).join(" · ") || "No preliminary labels supplied"} — separate from the saved reviewer decision below.</dd></div>}
                      <div className="evidence-value"><dt>Source version / dates</dt><dd>{display(selectedRow.provenance?.engineVersion)} · run date {display(selectedRow.provenance?.sourceRunDate)} · file modified {display(selectedRow.provenance?.sourceFileModifiedAt)}</dd></div>
                    </dl>
                    {selectedRow.legacyWarning && <p className="review-warning">{selectedRow.legacyWarning}</p>}
                  </article>

                  <form className="panel decision-panel" onSubmit={saveReview}>
                    <div className="panel-heading"><div><p className="eyebrow">Saved on this browser</p><h4>Human review</h4></div><span className="human-only-label">{selectedReview ? `Last saved ${new Date(selectedReview.reviewedAt).toLocaleString()}` : "Pending review"}</span></div>
                    <fieldset className="decision-fieldset"><legend>Finding decision</legend><div className="decision-options">{DECISIONS.map(([id, label]) => <label className={`decision-option ${form.decision === id ? "is-checked" : ""}`} key={id}><input checked={form.decision === id} name="decision" onChange={() => updateForm("decision", id)} type="radio" value={id} /><span>{label}</span></label>)}</div></fieldset>
                    <div className="form-grid review-label-grid">
                      <label className="field-label">Reviewer identity<input autoComplete="name" onChange={(event) => updateForm("reviewer", event.target.value)} required value={form.reviewer} /></label>
                      {[
                        ["sameAssembly", "Same Assembly", "Do both records describe the same physical assembly?"],
                        ["pairLabel", "Pair validity", "Same applicable assembly and property—not whether there is a conflict."],
                        ["discrepancyLabel", "Actual discrepancy", "Is there a real contradiction between the applicable requirements?"],
                      ].map(([field, label, help]) => <label className="field-label" key={field}>{label}<span className="field-help">{help}</span><select onChange={(event) => updateForm(field, event.target.value)} required value={form[field]}><option value="">Select…</option>{LABELS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>)}
                      {form.decision === "duplicate" && <label className="field-label full-width">Duplicate of<select onChange={(event) => updateForm("duplicateOf", event.target.value)} required value={form.duplicateOf}><option value="">Choose a finding…</option>{rows.filter((row) => row.reviewKey !== selectedRow.reviewKey).map((row) => <option key={row.reviewKey} value={row.reviewKey}>{row.sourceIdentity} · {row.property || row.drawingIds.join("; ")}</option>)}</select></label>}
                      {form.decision === "confirmed" && <label className="field-label full-width">Supporting explanation and source references<textarea onChange={(event) => updateForm("supportingSource", event.target.value)} placeholder="Explain the contradiction and cite drawing ID / sheet / page and specification ID / section / page." required value={form.supportingSource} /></label>}
                      <label className="field-label full-width">{form.decision === "clarification" ? "Clarification notes (required)" : "Reviewer notes"}<textarea onChange={(event) => updateForm("comment", event.target.value)} placeholder="Add context, rationale, or next steps." required={form.decision === "clarification"} value={form.comment} /></label>
                    </div>
                    {formMessage && <p aria-live="polite" className={formMessage.startsWith("Saved") ? "form-feedback success" : "form-feedback"} role="status">{formMessage}</p>}
                    <div className="save-row"><button className="button button-primary" type="submit">Save review</button><button className="button button-secondary" name="save-action" type="submit" value="next">Save and next</button>{selectedReview && <span className="review-date">Created {new Date(selectedReview.createdAt).toLocaleString()} · updated {new Date(selectedReview.reviewedAt).toLocaleString()}</span>}</div>
                    <p className="privacy-note">Drafts are auto-saved as you edit. Reviews stay in this browser’s local storage. Export a JSON backup for safekeeping or transfer to another browser.</p>
                    {selectedReview?.auditHistory?.length > 0 && <details className="review-history"><summary>Review history ({selectedReview.auditHistory.length} saves)</summary><ol>{[...selectedReview.auditHistory].reverse().map((entry, index) => <li key={`${entry.reviewedAt}-${index}`}><strong>{DECISIONS.find(([id]) => id === entry.decision)?.[1]}</strong> · {entry.reviewer} · {new Date(entry.reviewedAt).toLocaleString()}<p>{entry.supportingSource || entry.comment || "No note recorded."}</p></li>)}</ol></details>}
                  </form>
                </section>
              )}
            </div>
          ) : activeTab === "coverage" ? (
            <section className="panel coverage-panel">
              <div className="panel-heading"><div><p className="eyebrow">Source drawing coverage</p><h3>Coverage report</h3></div><span className="record-count">{coverageRecords.length} records</span></div>
              <p className="coverage-intro">Coverage and extraction diagnostics only. These rows are not findings, matches, or human conflict decisions.</p>
              {coverageError ? <p className="review-alert" role="alert">{coverageError}</p> : (
                <>
                  <label className="search-control coverage-search"><span className="sr-only">Search coverage report</span><input onChange={(event) => setCoverageSearch(event.target.value)} placeholder="Search sheets, page types, flags…" type="search" value={coverageSearch} /></label>
                  <div className="table-scroll"><table className="match-table coverage-table"><thead><tr>{["PDF Page", "Sheet ID", "Sheet Title", "Page Type", "Quality Flags", "Target", "Total Spans", "Candidates", "Exported"].map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>
                    {coverageRecords.filter((row) => Object.values(row).join(" ").toLowerCase().includes(coverageSearch.trim().toLowerCase())).map((row, index) => <tr key={`${row["Sheet ID"]}-${row["PDF Page"]}-${index}`}><td>{display(row["PDF Page"])}</td><td>{display(row["Sheet ID"])}</td><td>{display(row["Sheet Title"])}</td><td>{display(row["Page Type"])}</td><td>{display(row["Quality Flags"])}</td><td>{display(row["Is Target Sheet"])}</td><td>{display(row["Total Spans"])}</td><td>{display(row.Candidates)}</td><td>{display(row.Exported)}</td></tr>)}
                    {!coverageRecords.length && <tr><td className="empty-cell" colSpan="9">No coverage report is available.</td></tr>}
                  </tbody></table></div>
                </>
              )}
            </section>
          ) : (
            <section className="glossary-layout">
              <section className="panel glossary-panel">
                <div className="panel-heading"><div><p className="eyebrow">Original team glossary CSV</p><h3>Abbreviations</h3></div><span className="record-count">{glossaryRows.length} entries</span></div>
                <label className="search-control glossary-search"><span className="sr-only">Search abbreviations</span><input onChange={(event) => setGlossarySearch(event.target.value)} placeholder="Search abbreviation, definition, page…" type="search" value={glossarySearch} /></label>
                <div className="glossary-list">{glossaryRows.map((entry) => <button aria-pressed={selectedAbbreviation === entry._recordKey} className={`glossary-item ${selectedAbbreviation === entry._recordKey ? "selected" : ""}`} key={entry._recordKey} onClick={() => setSelectedAbbreviation(entry._recordKey)} type="button"><strong>{entry.abbrev}</strong><span>{entry.expansion}</span><small>PDF page {display(entry.pdf_page_index)}</small></button>)}{glossaryRows.length === 0 && <p className="empty-state">No glossary entries match this search.</p>}</div>
              </section>
              <aside className="panel glossary-detail">
                <p className="eyebrow">Original drawing context</p>
                {selectedAbbreviationEntry ? (
                  <>
                    <h3>{selectedAbbreviationEntry.abbrev}</h3>
                    <p className="glossary-expansion">{selectedAbbreviationEntry.expansion}</p>
                    <dl className="evidence-list">
                      <div className="evidence-value"><dt>PDF page</dt><dd>{display(selectedAbbreviationEntry.pdf_page_index)}</dd></div>
                      <div className="evidence-value"><dt>Entity type</dt><dd>{display(selectedAbbreviationEntry.entity_type)}</dd></div>
                      <div className="evidence-value"><dt>Candidate</dt><dd>{display(selectedAbbreviationEntry.candidate)}</dd></div>
                    </dl>
                    <h4 className="quote-label">Matching drawing text blocks</h4>
                    {glossaryContextError && <p className="review-warning" role="status">Drawing context is unavailable: {glossaryContextError}</p>}
                    {glossaryContext.length > 0 ? glossaryContext.slice(0, 3).map((block) => <div className="context-block" key={block._recordKey}><small>Page {block.pdf_page_index} · block {block.block_id} · {block.source_file}</small><SourceQuote>{block.text}</SourceQuote></div>) : !glossaryContextError && <p className="empty-state">No matching text block is available for this glossary page.</p>}
                  </>
                ) : <p className="empty-state">Select an abbreviation to inspect its expansion and available source context.</p>}
              </aside>
            </section>
          )}

          <section className="panel backup-panel">
            <div><p className="eyebrow">Portable review data</p><h3>Export and restore</h3><p>CSV contains original text and current human fields. JSON backups are restricted to this dataset and version.</p></div>
            <div className="backup-actions"><button className="button button-secondary" onClick={exportBackup} type="button">Download JSON backup</button><label className="button button-secondary restore-control">Choose JSON backup<input accept=".json,application/json" onChange={inspectBackup} type="file" /></label></div>
            {restoreError && <p className="review-alert full-width" role="alert">{restoreError}</p>}
            {restorePreview && <div className="restore-preview"><p>{restorePreview.filename}: {restorePreview.incoming.length} reviews validated for {dataset.id} / {dataset.version}; {restorePreview.collisions} key conflicts.</p><button className="button button-primary" onClick={() => restoreBackup(false)} type="button">Merge (keep existing)</button><button className="button button-secondary" onClick={() => restoreBackup(true)} type="button">Replace matching reviews</button><button className="text-button" onClick={() => setRestorePreview(null)} type="button">Cancel</button></div>}
            {downloadMessage && <p aria-live="polite" className="form-feedback success" role="status">{downloadMessage}</p>}
          </section>
        </>
      )}

      {zoomImage && <div className="image-modal" onClick={() => setZoomImage(null)} role="presentation"><div aria-labelledby="zoom-title" aria-modal="true" className="image-modal-content" onClick={(event) => event.stopPropagation()} role="dialog"><div><h2 id="zoom-title">{zoomImage.id}</h2><button className="button button-secondary" onClick={() => setZoomImage(null)} type="button">Close</button></div><img alt={`Zoomed evidence crop ${zoomImage.id}`} src={`${import.meta.env.BASE_URL}${zoomImage.url.replace(/^\//, "")}`} /></div></div>}
    </main>
  );
}

export default App;
