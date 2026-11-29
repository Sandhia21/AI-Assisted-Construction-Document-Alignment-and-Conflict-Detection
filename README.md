# MCSD APEX Center Construction Document Review

Human-review interface for comparing construction drawing requirements with specification evidence for the Murray City School District APEX Center.

## Project status

The React/Vite dashboard is implemented for reviewing the supplied team datasets. The primary main queue is now sourced from `RO_Construction_V5_Final.xlsx` / `Key Findings` and contains 386 ranked numerical findings: 378 `INSUFFICIENT_EVIDENCE`, 3 `COMPATIBLE_VALUES`, and 5 `NOT_APPLICABLE`. The V5 workbook also supplies 1,921 candidate matches, 30 rejected candidates, unmatched-drawing/specification diagnostics, and six synthetic-arithmetic validations. Human decisions start pending; machine assessments are not reviewer decisions.

The current local automated check passes 50 tests, and the production build succeeds. V5 drawing images are linked for all 386 findings in the primary queue. No human decisions have been recorded yet, and there is no confirmed live deployment.

### Contributions

- **Sandhia Maheshwari — Team 5 human-review interface:** evidence display; dataset selection; review workflow and decision validation; browser-local saving and review history; queue search, filters and pagination; all-review and filtered-view CSV export; versioned JSON backup and restore.
- **Teammates:** document extraction, source datasets, drawing crops, and matching/engine results. This interface presents those outputs for human review; it does not rebuild the extraction or matching engine.

### Implemented features

- The main review queue now uses V5 `Key Findings`; earlier V3.9/V3.3/V3.2 datasets remain available separately and retain provenance.
- The V5 `Retrieval results` view exposes Candidate Matches, Rejected Candidates, Unmatched Drawing Rows, Unmatched Drawings, and Unmatched Specs separately from the human-review queue.
- Retrieval tables use readable labels and reasons, omit internal row keys and raw ranking scores, and keep long evidence text readable in a horizontally scrollable layout.
- Queue descriptions are short, neutral summaries of available evidence; source identifiers are kept in expandable references. A separate advisory screens only narrowly recognized numeric properties and never replaces an assessment or makes a human decision.
- Drawing evidence, delivered crop images, missing-image states, source text, and machine assessments are displayed separately from saved human labels. Drawing-only extraction fields designated unused are labeled accordingly without changing source blanks; blank Coverage quality fields use the confirmed extraction-result labels.
- Finding details include expandable, project-specific review-guide context. Section references are normalized and linked to drawing groups from sheet metadata; ambiguous links remain undetermined. Guide listings do not establish specification applicability or conflicts and never filter candidate comparisons.
- The V5 workbook records 504 drawing rows and 10,222 specification rows. Its finding text and assessments are displayed from the workbook; drawing crop and source metadata are attached only by exact drawing ID.
- The evidence refresh retained the existing 172 prepared review keys and queue rows; only attached drawing-evidence metadata and diagnostics were refreshed. No review-storage key migration was needed.
- Review decisions support confirmed conflict, not a conflict, duplicate, and needs clarification, with validation for required fields and contradictory labels.
- Dataset/version-scoped reviews and drafts are stored in this browser's local storage. Review history is retained; CSV exports and JSON backup/restore are available.
- Search includes the generated descriptions and advisory text. Human-status, engine-assessment and image-availability filters, pagination, concise data-quality notes and the complete ten-column coverage report are available. Blank Coverage `Quality Flags` and `Top Entity Types` values show “No flags reported” and “No entities detected”; these describe extraction results and do not establish that entities are absent from actual drawings. Other missing values remain unavailable. The abbreviation glossary is not shown in the reviewer interface.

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

## Deploy to GitHub Pages

The repository includes a GitHub Actions workflow that builds and deploys the site when changes are pushed to `main`, or when manually started from the Actions tab. In the repository's **Settings → Pages**, set the build and deployment source to **GitHub Actions**. The first successful workflow run publishes the site at `https://<owner>.github.io/<repository>/`.

The build config automatically uses the repository subpath on GitHub Actions and `/` for local development. The deployed site contains the app's built assets, including files from `public/`; ensure those review datasets and evidence images are approved for public access before deployment. Reviews saved in a browser remain local to that browser and are not shared with other users.

## Reviewer walkthrough

1. Choose a dataset from the selector. The primary V5 human-review queue has 386 numerical findings. Use **Retrieval results** to inspect the separate 1,921 ranked candidates and unmatched/rejected diagnostics. Earlier review datasets remain separate.
2. Select **Review** on a queue row. Compare drawing and specification text, source IDs, sheet/page details, available crops, and the separate machine assessment.
3. Record the human decision and required reviewer fields. Use **Save review** or **Save and next**.
4. Return to the queue and reopen the same finding to inspect or edit its saved review.
5. Use **Export all reviews** or **Export filtered view** for CSV. Use **Download JSON backup** to preserve dataset-scoped reviews and **Choose JSON backup** to restore a compatible backup.

### Where reviews are saved

Saved reviews and in-progress drafts are stored in the browser's local storage for the current browser profile and site origin. They are not uploaded to a server, shared with teammates automatically, or synchronized across browsers. Clearing browser site data can remove them. Export JSON backups regularly and transfer them securely when handing reviews to another person. Restores are validated against dataset and version identity; they are not intended to attach a review to a different dataset.

## Data provenance and limitations

- The main queue is sourced from `RO_Construction_V5_Final.xlsx`, sheet `Key Findings`: 386 findings, comprising 378 `INSUFFICIENT_EVIDENCE`, 3 `COMPATIBLE_VALUES`, and 5 `NOT_APPLICABLE`. These are machine outputs, not human decisions; no conflicts are confirmed by the workbook.
- V5 also supplies 1,921 Candidate Matches, 30 Rejected Candidates, 36 Unmatched Drawing Rows, 33 Unmatched Drawings, and 55 Unmatched Specs. The workbook's Estimator Review sheet has no data rows. The Validation sheet reports six synthetic arithmetic tests, not human validation against project drawings.
- The advisory property screen is not part of the imported engine output. It requires a single recognized property and measurement on each side, preserves source units and minimum/maximum qualifiers in its message, and still requires human confirmation of assembly, scope, and applicability. It does not hide candidates or classify conflicts.
- The simplified dataset is a separate set of six grouped findings and nine comparisons. Source IDs, drawing pages, and grouping are retained.
- The V5 `Final_Text_Extraction(1).csv` is checked against each finding using specification ID, exact source or requirement text, section, and PDF page; 350 of 386 references match, while 36 need manual source checking. The matched CSV record is displayed as supporting evidence, but this is not a visual check against the original specification PDF. Extracted text is cleaned text, not untouched PDF transcription. A run manifest is still needed to prove which exact inputs generated the V5 workbook. The separate `extracted_blocks.csv` is not used as the human-review specification source.
- The source workbook did not supply an engine run date. “Dashboard data refreshed” is when the local preparation step generated the dashboard data, displayed in the browser's local time; it is not the source engine run date.
- The drawing-source bundle has 504 candidate rows, 503 unique source IDs, and 503 manifest entries. The supplied crop archive was validated against all 500 successful manifest entries before extraction into `public/evidence/` (without a nested `evidence_crops` directory). It contains 500 uniquely named image files but 469 unique image contents; duplicate-content files remain intact under their original names. There are 501 available candidate rows, 500 available unique IDs, and three failed crops. Counts are kept separate in the data-quality notes and audit. The row-level audit is [crop-delivery-audit.csv](./reports/crop-delivery-audit.csv), with aggregate counts in [crop-delivery-audit-summary.json](./reports/crop-delivery-audit-summary.json). The newly supplied `automatic_requirements (8).csv` contains 504 embedded image payloads (501 JPEGs and three PNG placeholders) plus byte counts. The dashboard computes SHA-256 from those bytes: all 501 delivered crops match the existing image bundle, with zero mismatches; the other three are 70-byte, 1×1 placeholders and remain failed. The CSV itself has no explicit image-hash column. The previously missing A351 crop `a633aee643d3a268_req` is available for PDF page 35. Both `f0916b98cc58cbaf_xref` source records, Entity ID/Tag `161` and `177`, are retained and reference the same image.
- The supplied `APEX Drawing to Specification Review Matrix.xlsx` / `Review Matrix` is shown only as project-specific review guidance. Merged drawing-group labels are expanded during preprocessing. A listed section does not establish applicability, and an unlisted section does not reject or hide a comparison. Original specification titles, source evidence, machine assessments, and human decisions remain separate.
- The latest `Final_Text_Extraction.csv` is byte-identical to the staged `Final_Text_Extraction(1).csv`; V5 reports 10,222 specification rows. It contains hierarchy, conditions, source text, and PDF page; `AUTO-00489` is the R-30 minimum requirement in section `07 5419`, PDF page 443. The supplied `text_extraction.py` declares 21 output columns while this CSV has 18; `Drawing Topic / Property`, `BID SET Section`, and `Match Source` are absent, and eight `Requirement` cells are empty. `automatic_requirements (8).csv` is staged, but whether it was the exact V5 run input is not established. With the new drawing CSV and this specification CSV, the notebook reproduces all 1,921 V5 Candidate Matches row-for-row. Its rerun produces 390 Key Findings versus V5's 386: 374 drawing/specification pairs overlap, 16 appear only in the rerun, and 12 appear only in V5. It also produces 12 Rejected Candidates versus V5's 30. Retrieval is reproducible; the numerical finding/rejection stage is not. Keep V5 as the review queue and ask the engine owner to explain the remaining differences and provide the matching run configuration.
- A source ID by itself is not proof that two records refer to the same assembly or requirement. AUTO identifiers can be renumbered between extraction runs. Unverified or conflicting mappings must remain flagged; they must not be presented as verified evidence.
- The datasets do not establish construction context or human conflict labels by themselves. Do not interpret unmatched rows as conflicts or report model accuracy/recall from unreviewed candidates.

## Upstream follow-up

- Ask the engine owner to supply a reproducible manifest for V5: exact drawing/specification input filenames, SHA-256 hashes, run configuration/thresholds, code/notebook revision, date, and data-preparation steps. Ask why the latest notebook rerun's numerical findings and rejected candidates differ from V5. Request a reviewed sample set with source page citations, especially for `COMPATIBLE_VALUES`, `NOT_APPLICABLE`, and high-ranking candidates.
- Sponsor roof example: drawing `a633aee643d3a268_req` is sheet A351, PDF page 35. The V5 workbook compares it with `AUTO-00489` (`R-30 minimum`, section 07 5419, PDF page 443) and marks `COMPATIBLE_VALUES`; another candidate, `AUTO-00494`, remains insufficient evidence. The drawing crop is available. Applicability and final review remain human decisions.
- Confirm whether the supplied `automatic_requirements (8).csv` is the exact V5 drawing input. Resolve the output schema mismatch/eight empty requirements and provide corrected source evidence where available.
- Provide compatible matching output with confirmed drawing/specification source versions and valid links to drawing and specification evidence. Do not activate or join an alternate version by AUTO ID alone.
- Sponsor acceptance of the resulting review workflow and any final human decisions remains pending. The project review guide is not a substitute for sponsor acceptance or source evidence.
