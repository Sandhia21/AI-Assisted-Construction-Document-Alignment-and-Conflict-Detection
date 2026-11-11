# Sponsor review checklist

**Sponsor approval is pending.** This checklist is for reviewing the human-review interface. Acceptance of this interface does not by itself accept the full Team 5 project, extraction outputs, matching results, or construction findings.

## Demonstration sequence

1. Open the dashboard and select **Main engine review**.
2. Show that candidate rows are pending human review and machine assessments are labeled separately.
3. Open one finding; compare the drawing requirement, specification requirement, source references, and any available crop.
4. Explain the decision choices and their required reviewer fields. Do not save an invented or demonstration conflict into a real review profile.
5. Return to the queue, show filters and status counts, then reopen a previously saved review if a non-sensitive example is available.
6. Show CSV export and JSON backup/restore. Use an isolated test profile for any save/restore demonstration.
7. Explain missing-image and unavailable-source-context states and ask the sponsor to review the open questions below.

## Sponsor questions

- Are the four decision choices — **Confirmed conflict**, **Not a conflict**, **Duplicate**, and **Needs clarification** — appropriate?
- For a confirmed conflict, are reviewer identity, same assembly, pair validity, actual discrepancy, explanation, and source references sufficient? Are any additional evidence requirements needed?
- Who has authority to submit or approve a human decision?
- Who owns and resolves **Needs clarification** items, and how should ownership and follow-up be recorded?
- Are the CSV export fields sufficient for your downstream review? Which additional provenance or status fields are required?
- Is saving reviews only in the current browser profile acceptable, provided reviewers export and securely transfer JSON backups? Is centrally shared storage required?
- What criteria should distinguish human-review acceptance from acceptance of the full team project?

## Human-review interface acceptance

| Requirement | Evidence | Status | Sponsor comments |
|---|---|---|---|
| Main queue shows 157 supplied candidate pairs, initially pending for human review | `npm test`; `src/reviewDatasets.test.js` | Implemented; sponsor review pending | |
| Simplified dataset remains separate and retains six grouped findings / nine comparisons | `npm test`; `src/reviewDatasets.test.js` | Implemented; sponsor review pending | |
| Machine assessment remains separate from human decision | Dashboard queue and review workspace | Implemented; sponsor review pending | |
| Evidence view retains source references and reports unavailable crops/context honestly | Dashboard; `README.md`; `EXTRACTION_PIPELINE.md` | Implemented; sponsor review pending | |
| Decision form validates required and contradictory reviewer choices | `npm test`; `src/reviewModel.test.js` | Implemented; sponsor review pending | |
| Reviews/drafts remain browser-local and can be exported/backed up | Dashboard; CSV/JSON workflow | Implemented; sponsor review pending | |
| Sponsor approval of the human-review interface | Sponsor walkthrough and recorded feedback | **Pending** | |

## Full Team 5 project acceptance — separate decision

| Requirement | Evidence | Status | Sponsor comments |
|---|---|---|---|
| Final source documents and extraction/matching versions confirmed by the team | Team confirmation required; see [team handoff](./TEAM_HANDOFF.md) | Pending team confirmation | |
| Missing crop/context limitations accepted or resolved | Counts and IDs in `README.md` and [team handoff](./TEAM_HANDOFF.md) | Pending sponsor/team review | |
| End-to-end project acceptance | Sponsor's stated acceptance criteria | **Pending; not inferred from UI acceptance** | |
