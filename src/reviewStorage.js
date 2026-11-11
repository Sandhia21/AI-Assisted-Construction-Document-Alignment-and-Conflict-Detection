export const REVIEW_STORAGE_KEY = "construction-document-human-reviews-v3";
export const LEGACY_REVIEW_STORAGE_KEY = "construction-document-review-decisions-v2";

export function loadReviewDecisions(storage = window.localStorage) {
  const saved = storage.getItem(REVIEW_STORAGE_KEY);
  if (!saved) return {};
  const decisions = JSON.parse(saved);
  if (!decisions || Array.isArray(decisions) || typeof decisions !== "object") {
    throw new Error("Saved review decisions have an invalid format.");
  }
  return decisions;
}

export function saveReviewDecisions(decisions, storage = window.localStorage) {
  storage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(decisions));
}

export function loadUnassignedLegacyDecisions(storage = window.localStorage) {
  const saved = storage.getItem(LEGACY_REVIEW_STORAGE_KEY);
  if (!saved) return {};
  const decisions = JSON.parse(saved);
  if (!decisions || Array.isArray(decisions) || typeof decisions !== "object") {
    throw new Error("Previously saved reviews have an invalid format.");
  }
  return decisions;
}
