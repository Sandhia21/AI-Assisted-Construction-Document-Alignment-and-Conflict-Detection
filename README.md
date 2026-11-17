# MCSD APEX Center Construction Document Review

Human-review interface for comparing construction drawing requirements with specification evidence for the Murray City School District APEX Center.

## Project status

The React/Vite dashboard is implemented for reviewing the supplied team datasets. The current prepared data contains 157 main candidate pairs from `RO_Final_Engine_Results.xlsx` / `Candidate Decisions`, all with the machine assessment `INSUFFICIENT_EVIDENCE`, and six grouped simplified findings covering nine comparisons. Human decisions start pending; machine assessments are not reviewer decisions.

The latest local automated check passes 37 tests, and the production build succeeds. Dashboard screenshots were supplied by the project owner; interactive browser checks have not been independently run. There is no confirmed live deployment.

### Contributions

- **Sandhia Maheshwari — Team 5 human-review interface:** evidence display; dataset selection; review workflow and decision validation; browser-local saving and review history; queue search, filters and pagination; all-review and filtered-view CSV export; versioned JSON backup and restore.
- **Teammates:** document extraction, source datasets, drawing crops, and matching/engine results. This interface presents those outputs for human review; it does not rebuild the extraction or matching engine.

### Implemented features

- Main candidate-pair and simplified grouped-finding datasets remain separate and retain source provenance.
- Queue descriptions are short, neutral summaries of available evidence; source identifiers are kept in expandable references. A separate advisory screens only narrowly recognized numeric properties and never replaces an assessment or makes a human decision.
- Drawing evidence, delivered crop images, missing-image states, source text, and machine assessments are displayed separately from saved human labels. The detail view exposes mapped drawing-source metadata, uniquely verified specification context, and additional supplied source-workbook fields; absent source fields and crops remain explicitly unavailable.
- Review decisions support confirmed conflict, not a conflict, duplicate, and needs clarification, with validation for required fields and contradictory labels.
- Dataset/version-scoped reviews and drafts are stored in this browser's local storage. Review history is retained; CSV exports and JSON backup/restore are available.
- Search includes the generated descriptions and advisory text. Human-status, engine-assessment and image-availability filters, pagination, source diagnostics and the complete ten-column coverage report are available. Blank coverage cells are described as unavailable in source data because the export does not distinguish extraction failures from other missing values. The abbreviation glossary is not shown in the reviewer interface; abbreviation processing remains available to the legacy classifier.

## Run, test, and build

Prerequisites: Node.js **20.19 or later in the 20.x line, or 22.12 or later**, as required by the Vite version in the lockfile; npm; and a network connection for the initial dependency install.

From the project directory:

```powershell
npm ci
npm run dev
```

Open the localhost URL printed by Vite. In another terminal, run:

```powershell
npm test
npm run build
```

To serve the production build locally, first run `npm run build`, then `npm run preview`.

The app uses the prepared JSON and images in `public/`; ordinary development does not run Python extraction on startup. If source inputs are present and intentionally being reprocessed, `npm run prepare:data` runs `scripts/preprocess_team_data.py` using Python 3 standard-library modules and writes prepared files under `public/data/` and `public/evidence/`. Review the source files and outputs before running it because it regenerates those app assets. For the separate PDF extraction pipeline and its additional dependencies, see [EXTRACTION_PIPELINE.md](./EXTRACTION_PIPELINE.md).

## Reviewer walkthrough

1. Choose a dataset from the selector. The main engine queue has 157 candidate pairs; the simplified dataset has six grouped findings with nine source comparisons.
2. Select **Review** on a queue row. Compare drawing and specification text, source IDs, sheet/page details, available crops, and the separate machine assessment.
3. Record the human decision and required reviewer fields. Use **Save review** or **Save and next**.
4. Return to the queue and reopen the same finding to inspect or edit its saved review.
5. Use **Export all reviews** or **Export filtered view** for CSV. Use **Download JSON backup** to preserve dataset-scoped reviews and **Choose JSON backup** to restore a compatible backup.

### Where reviews are saved

Saved reviews and in-progress drafts are stored in the browser's local storage for the current browser profile and site origin. They are not uploaded to a server, shared with teammates automatically, or synchronized across browsers. Clearing browser site data can remove them. Export JSON backups regularly and transfer them securely when handing reviews to another person. Restores are validated against dataset and version identity; they are not intended to attach a review to a different dataset.

## Data provenance and limitations

- The main queue is sourced from `RO_Final_Engine_Results.xlsx`, sheet `Candidate Decisions`. Its recorded engine version is `FINAL-1.2-RECALL-AUDITED`; a source run date is not supplied in the workbook data.
- All 157 main-engine rows currently report `INSUFFICIENT_EVIDENCE`; the dashboard labels these as having no actionable assessment and does not invent conflict/no-conflict outcomes. Reducing false-positive review work requires validated updated engine output; the review interface cannot safely infer those decisions from incomplete source fields.
- The advisory property screen is not part of the imported engine output. It requires a single recognized property and measurement on each side, preserves source units and minimum/maximum qualifiers in its message, and still requires human confirmation of assembly, scope, and applicability. It does not hide candidates or classify conflicts.
- The simplified dataset is a separate set of six grouped findings and nine comparisons. Source IDs, drawing pages, and grouping are retained.
- The bundled extracted specification context has a recorded SHA-256 fingerprint in [EXTRACTION_PIPELINE.md](./EXTRACTION_PIPELINE.md). It verifies unique text/section/PDF-page context for 143 of 157 main findings; 14 remain unavailable. The six simplified findings are not verified against this extraction. Extracted text is cleaned text, not untouched PDF transcription.
- The drawing-source bundle records 504 rows and 503 manifest entries. The prepared image mapping reports 180 available images, 320 referenced images missing from the delivered archive, and three failed/empty crops. The full ID/sheet/PDF-page/expected-filename list is in [crop-delivery-audit.csv](./reports/crop-delivery-audit.csv). Known simplified roof crops are absent: `c0aa1c54b3f0eb14_req` (PDF page 31, sheet A190), `a633aee643d3a268_req` (page 35, A351), and `c8403b8bdb9ea1a8_req` (page 36, A352). Three empty-rectangle crop records are `b6536fdcb0b3bbb1_req`, `16c96baf276514c4_req`, and `7d0a6d3416ea7f6e_req`. The dashboard keeps text and references visible when an image is unavailable.
- A source ID by itself is not proof that two records refer to the same assembly or requirement. AUTO identifiers can be renumbered between extraction runs. Unverified or conflicting mappings must remain flagged; they must not be presented as verified evidence.
- The datasets do not establish construction context or human conflict labels by themselves. Do not interpret unmatched rows as conflicts or report model accuracy/recall from unreviewed candidates.

## Upstream follow-up

- Ask the engine owner to validate the 157 `Candidate Decisions` results, which currently all contain `INSUFFICIENT_EVIDENCE`, and correct only unsupported pairings, property mappings, or reasons. Legitimate uncertainty is not itself an engine defect. Fence examples include drawing `8833696d17374edb_req` with specification `AUTO-00859` (drawing: `CHAIN LINK FENCE 6'-0" HEIGHT`; specification: `0.120-inch-diameter wire size; 48 inches high, minimum;` plus separate post/rail dimensions) and drawing `f80b306f36930317_req` with the same specification (drawing: gate width and height). The source property is the generic `length`; it does not establish a like-for-like fence/gate/wire/post comparison. Confirm property and assembly relationships before changing an assessment; do not compare unrelated values or call these conflicts without applicability and scope.
- For the sponsor roof example, drawing `a633aee643d3a268_req` is sheet A351, PDF page 35; specification `AUTO-04593` is section 07 5419, PDF page 443, with the verified source title `POLYVINYL-CHLORIDE (PVC) ROOFING`. The source requirements are `R-35 ROOF RIGID INSULATION BOARD SYSTEM` and `b) R-30 minimum`; the dashboard shows the mismatch as an advisory only. Applicability remains for human review.
- Ask the coverage source owner what blanks mean for each column, especially Quality Flags (91 blank rows) and Top Entity Types (6). Sheet ID and Sheet Title each have 14 blanks in [coverage_report (6).csv](../team-inputs/coverage_report%20(6).csv). Supply corrections only where the source establishes values; a blank Quality Flags cell may mean no flags were recorded.
- The delivered drawing crop `public/evidence_crops/a633aee643d3a268_req.jpg` is missing for the roof example (A351, PDF page 35). The drawing-evidence record marks it as expected but no image is present in the delivered archive. The full audit separates 320 `missing-delivered` files from three `crop-failed` records; no delivered-image URL points to a broken local path. Ask the drawing-evidence owner for missing files, starting with the A351 crop.
