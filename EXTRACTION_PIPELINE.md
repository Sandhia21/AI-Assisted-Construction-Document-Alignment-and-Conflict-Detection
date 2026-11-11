# Specification extraction pipeline

The supplied extraction scripts are separate from the dashboard. They clean
text and write fixed filenames; do not run them in the project root or replace
the current review dataset with their output.

## Required inputs and outputs

1. Copy the supplied `extract_blocks.py` and `Final_text_extraction.py`
   unchanged into a new, versioned run directory, for example
   `team-inputs\extraction-runs\2026-11-10-run-02\`.
2. In that run directory, place the specification PDF at
   `pdfs\MCSD APEX CENTER_BID SET_SPECIFICATIONS.pdf`.
3. Run `extract_blocks.py` first. It requires PyMuPDF (`pymupdf`) and pandas,
   reads the relative PDF path above, and writes `extracted_blocks.csv` in the
   current working directory.
4. Run `Final_text_extraction.py` second in the same run directory. It requires
   pandas, reads `extracted_blocks.csv`, and writes
   `automatic_requirements.csv` in the current working directory.

Run both scripts only after confirming the PDF exists. A Windows PowerShell
sequence, started from the project root, is:

```powershell
$run = "team-inputs\extraction-runs\2026-11-10-run-02"
New-Item -ItemType Directory -Force "$run\pdfs" | Out-Null
Copy-Item "C:\Users\sandh\Downloads\extract_blocks.py" "$run\extract_blocks.py"
Copy-Item "C:\Users\sandh\Downloads\Final_text_extraction.py" "$run\Final_text_extraction.py"
Copy-Item "C:\Users\sandh\Downloads\MCSD APEX CENTER_BID SET_SPECIFICATIONS.pdf" "$run\pdfs\MCSD APEX CENTER_BID SET_SPECIFICATIONS.pdf"
py -m venv "$run\.venv"
& "$run\.venv\Scripts\python.exe" -m pip install PyMuPDF==1.26.7 pandas
Push-Location $run
try {
    & ".\.venv\Scripts\python.exe" ".\extract_blocks.py"
    if ($LASTEXITCODE -ne 0) { throw "extract_blocks.py failed with exit code $LASTEXITCODE" }
    & ".\.venv\Scripts\python.exe" ".\Final_text_extraction.py"
    if ($LASTEXITCODE -ne 0) { throw "Final_text_extraction.py failed with exit code $LASTEXITCODE" }
}
finally {
    Pop-Location
}
```

The first isolated run is complete in
`team-inputs\extraction-runs\2026-11-10-run-01\`. It produced 17,156 rows in
`extracted_blocks.csv` and 14,267 rows in `automatic_requirements.csv`. Its
extracted-block CSV is bundled for the dashboard at
`public\data\extraction-runs\2026-11-10-run-01\extracted_blocks.csv` and is
loaded as a separate, fingerprinted source-context version. The current
`review-datasets.json` and candidate AUTO IDs were not replaced.

Use a new run-directory name for every extraction. Do not copy outputs back
over the team's current `automatic_requirements.csv`. Keep the run outputs
together so their provenance remains clear. For a future context run, copy the
verified `extracted_blocks.csv` to a new versioned public data path and update
`OPTIONAL_SOURCES.extractedBlocks.file` in `src\sourceMappings.js`.

The bundled source-context asset has SHA-256
`7ac7294f58d6a0630f5c69d59531ace8619aeb8c68915928c985701618b3679a`.
Automated tests assert this fingerprint, row count, source schema, and verified
context counts so an accidental replacement is detected.

## Identity and source context

The scripts clean extracted text; their text is not untouched PDF transcription.
`extract_blocks.py` retains hierarchy, printed `spec_page`, PDF `pdf_page`,
`block_id`, and coordinates in `extracted_blocks.csv`. The second script
deduplicates and renumbers `AUTO-xxxxx` identifiers and drops block IDs and
coordinates. AUTO IDs are not stable across extraction runs.

Do not join a new extraction to existing candidates by AUTO ID, BLOCK ID, or row
position. Use an explicit verified crosswalk or compare the exact extracted
text, specification section, and PDF page; otherwise keep the context
unavailable. The dashboard automatically loads the bundled extracted blocks
and shows context only for unique verified matches. For this run, 143 of 157
main candidates have unique verified context; the other 14 remain unavailable.
All six simplified findings remain unverified against this extraction and
continue to show the original finding text without an extracted-context join.
Printed specification page and PDF page remain distinct.

The scripts do not create evidence crops. Existing drawing crops remain the
only image evidence source.
