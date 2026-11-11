# Team handoff checklist

This handoff separates facts in the prepared assets and automated tests from items that still require confirmation by the extraction/matching owners or reviewer.

## Verified from supplied files and automated checks

- The main dataset is `RO_Final_Engine_Results.xlsx`, sheet `Candidate Decisions`: 157 candidate pairs, each supplied with `INSUFFICIENT_EVIDENCE`. Human reviews start pending.
- The recorded main engine version is `FINAL-1.2-RECALL-AUDITED`. The workbook does not supply a source run date.
- The separate simplified workbook is `RO_Construction_V3_9_Simplified_20261110_012128.xlsx`: six grouped findings covering nine comparisons, with drawing IDs/pages retained.
- The bundled extraction run is `team-inputs/extraction-runs/2026-11-10-run-01/`; its outputs and exact fingerprint/limitations are documented in [EXTRACTION_PIPELINE.md](../EXTRACTION_PIPELINE.md). Exact text, section, and PDF page identify verified context for 143/157 main candidates. Fourteen main candidates remain unavailable; all six simplified findings remain unverified against this extraction.
- Prepared drawing evidence contains 504 drawing records and 503 manifest entries. The app maps 180 available images, 320 missing delivered images, and three failed/empty crops. These are image-delivery states, not matching outcomes.
- The following known simplified roof crops are referenced but missing from the delivered archive:

| Drawing record ID | PDF page | Drawing sheet | Current state |
|---|---:|---|---|
| `c0aa1c54b3f0eb14_req` | 31 | A190 | Referenced; image not delivered |
| `a633aee643d3a268_req` | 35 | A351 | Referenced; image not delivered |
| `c8403b8bdb9ea1a8_req` | 36 | A352 | Referenced; image not delivered |

- Crop audit records with empty rectangles are `b6536fdcb0b3bbb1_req`, `16c96baf276514c4_req`, and `7d0a6d3416ea7f6e_req`.
- Regression tests assert that drawing ID `92021e96fd98e21d_req` resolves to sheet `A110.2` from the exact drawing-source mapping, without inventing a sheet on the candidate row.
- Tests verify that AUTO-ID conflicts do not replace original finding text with unrelated specification content. These are automated expectations, not a manual review of the construction decision.
- Browser screenshots shared by the project owner show the queue, evidence workspace, and review form. They are user-provided; no isolated browser test or screenshot capture was performed for this handoff.

## Awaiting team/reviewer confirmation

- [ ] Confirm the authoritative final matching result file, engine version, source-document set/version, and source run date. Do not infer “final” from a filename or UI label alone.
- [ ] Confirm whether the three known missing roof crops and three failed crop records can be redelivered or must remain text/reference-only.
- [ ] Manually inspect representative findings against the source documents and record reviewer, source references, expected decision, and rationale below. Automated regression checks are not a substitute for this check.
- [ ] Confirm who receives the exported human decisions, in what format, and how they are merged with the team's deliverables.
- [ ] Confirm who owns clarification requests and the expected response/closure process.
- [ ] Agree and record the final dataset date/version before the sponsor handoff.
- [ ] Obtain sharing approval for the source documents, datasets, and evidence assets before publishing them.

### Manual example review record

No manual construction finding has been marked as confirmed by this handoff. Use this table only after a reviewer checks the cited source documents.

| Example | Automated/source fact | Expected manual-review handling pending source check | Reviewer / result |
|---|---|---|---|
| `92021e96fd98e21d_req` | Exact source mapping resolves drawing sheet `A110.2`; the source row is in the main candidate dataset. | Inspect the referenced crop/source text and specification; leave pending until a reviewer records a decision. | Awaiting review |
| `c0aa1c54b3f0eb14_req` (`F-01`) | Simplified finding cites PDF page 31, sheet A190; crop is not in the delivered archive. | Show the reference and missing-image state; obtain source evidence before any conflict decision. | Awaiting review |

## Receiving exported decisions

**Recipient and transfer procedure are not yet specified.** The product owner/team should identify the recipient and agree a secure transfer method for the versioned JSON backup or CSV export. Reviews are currently stored only in the reviewer's browser profile; they are not delivered to teammates automatically.
