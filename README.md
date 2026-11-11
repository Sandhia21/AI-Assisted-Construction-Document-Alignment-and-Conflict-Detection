# MCSD APEX Center Construction Document Review

Human-review interface for comparing construction drawing requirements with specification evidence for the Murray City School District APEX Center.

## Project status

The React/Vite dashboard is implemented for reviewing the supplied team datasets. The current prepared data contains 157 main candidate pairs from `RO_Final_Engine_Results.xlsx` / `Candidate Decisions`, all with the machine assessment `INSUFFICIENT_EVIDENCE`, and six grouped simplified findings covering nine comparisons. Human decisions start pending; machine assessments are not reviewer decisions.

The latest local automated check reports 26 passing tests. Browser screenshots were supplied by the project owner and are user-reported visual evidence; they were not captured or independently exercised by this documentation task. There is no confirmed live deployment.

### Contributions

- **Sandhia Maheshwari — Team 5 human-review interface:** evidence display; dataset selection; review workflow and decision validation; browser-local saving and review history; queue search, filters and pagination; all-review and filtered-view CSV export; versioned JSON backup and restore.
- **Teammates:** document extraction, source datasets, drawing crops, and matching/engine results. This interface presents those outputs for human review; it does not rebuild the extraction or matching engine.

### Implemented features

- Main candidate-pair and simplified grouped-finding datasets remain separate and retain source provenance.
- Drawing evidence, delivered crop images, missing-image states, source text, and machine assessments are displayed separately from saved human labels.
- Review decisions support confirmed conflict, not a conflict, duplicate, and needs clarification, with validation for required fields and contradictory labels.
- Dataset/version-scoped reviews and drafts are stored in this browser's local storage. Review history is retained; CSV exports and JSON backup/restore are available.
- Search, human-status, engine-assessment and image-availability filters, pagination, a glossary, source diagnostics and coverage report are available.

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
- The simplified dataset is a separate set of six grouped findings and nine comparisons. Source IDs, drawing pages, and grouping are retained.
- The bundled extracted specification context has a recorded SHA-256 fingerprint in [EXTRACTION_PIPELINE.md](./EXTRACTION_PIPELINE.md). It verifies unique text/section/PDF-page context for 143 of 157 main findings; 14 remain unavailable. The six simplified findings are not verified against this extraction. Extracted text is cleaned text, not untouched PDF transcription.
- The drawing-source bundle records 504 rows and 503 manifest entries. The prepared image mapping reports 180 available images, 320 referenced images missing from the delivered archive, and three failed/empty crops. Known simplified roof crops are absent: `c0aa1c54b3f0eb14_req` (PDF page 31, sheet A190), `a633aee643d3a268_req` (page 35, A351), and `c8403b8bdb9ea1a8_req` (page 36, A352). Three empty-rectangle crop records are `b6536fdcb0b3bbb1_req`, `16c96baf276514c4_req`, and `7d0a6d3416ea7f6e_req`. The dashboard keeps text and references visible when an image is unavailable.
- A source ID by itself is not proof that two records refer to the same assembly or requirement. AUTO identifiers can be renumbered between extraction runs. Unverified or conflicting mappings must remain flagged; they must not be presented as verified evidence.
- The datasets do not establish construction context or human conflict labels by themselves. Do not interpret unmatched rows as conflicts or report model accuracy/recall from unreviewed candidates.

## GitHub and sharing

GitHub hosts repository files; it does **not** automatically provide a live application. A deployment needs a separate hosting service and an explicitly configured deployment.

The project repository is [Sandhia21/AI-Assisted-Construction-Document-Alignment-and-Conflict-Detection](https://github.com/Sandhia21/AI-Assisted-Construction-Document-Alignment-and-Conflict-Detection). The owner confirmed it is private and authorized sharing the project materials there. Sponsors need repository access to view its source; publishing repository files does not deploy a live application. Repository visibility and access permissions are not changed by this project.

Sharing permission for the construction documents, source datasets, and evidence images has not been confirmed. Treat a **private repository as the default** until the project owner/team confirms permission for each item. Review `team-inputs/`, `public/data/`, and `public/evidence/` before sharing; these include project source files and/or derived copies needed by the dashboard. The `.gitignore` excludes local secrets, generated build/dependency folders, and local review-backup files, but intentionally does not exclude runtime datasets or evidence assets. No license has been added because ownership and licensing have not been confirmed.

## Screenshots

No screenshots have been added to the repository. The owner should capture these in an isolated browser profile with no personal review notes or saved reviews:

- `docs/screenshots/dashboard-queue.png` — dataset selector, summary, and review queue.
- `docs/screenshots/review-workspace.png` — evidence comparison and an untouched/pending review form.

## Review documents

- [Sponsor review checklist](./docs/SPONSOR_REVIEW_CHECKLIST.md)
- [Team handoff checklist](./docs/TEAM_HANDOFF.md)
- [Draft sponsor email — not sent](./docs/SPONSOR_EMAIL.md)
- [Specification extraction pipeline](./EXTRACTION_PIPELINE.md)
