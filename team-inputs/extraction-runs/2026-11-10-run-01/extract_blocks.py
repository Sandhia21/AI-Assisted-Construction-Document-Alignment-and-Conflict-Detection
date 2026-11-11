import pymupdf
import pandas as pd
import re


# ============================================================
# FILE SETTINGS
# ============================================================

PDF_FILE = (
    "pdfs/"
    "MCSD APEX CENTER_BID SET_SPECIFICATIONS.pdf"
)

OUTPUT_FILE = "extracted_blocks.csv"


# ============================================================
# BASIC TEXT CLEANING
# ============================================================

def clean_text(value):

    if value is None:
        return ""

    text = str(value)

    text = text.replace("‚Äì", "–")
    text = text.replace("‚Äî", "—")
    text = text.replace("\u00a0", " ")

    # Repair broken R-values.
    text = re.sub(
        r"R-\s*\n\s*(\d+)",
        r"R-\1",
        text,
        flags=re.IGNORECASE
    )

    cleaned_lines = []

    for line in text.splitlines():

        line = re.sub(
            r"\s+",
            " ",
            line
        ).strip()

        if line:
            cleaned_lines.append(line)

    return "\n".join(cleaned_lines)


def flatten_text(value):

    return re.sub(
        r"\s+",
        " ",
        clean_text(value)
    ).strip()


# ============================================================
# DOCUMENT STRUCTURE PATTERNS
# ============================================================

DATE_PATTERN = re.compile(
    r"\b\d{1,2}\s+"
    r"(?:"
    r"JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|"
    r"JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER"
    r")"
    r"\s+\d{4}\b",
    re.IGNORECASE
)


SECTION_PAGE_PATTERN = re.compile(
    r"SECTION\s+"
    r"(\d{2})\s*(\d{4})"
    r"\s*[–—-]\s*PAGE\s*(\d+)",
    re.IGNORECASE
)


SECTION_HEADER_PATTERN = re.compile(
    r"^SECTION\s+"
    r"(\d{2})\s*(\d{4})\b",
    re.IGNORECASE
)


PART_PATTERN = re.compile(
    r"^PART\s+"
    r"(\d+|I|II|III|IV|V)"
    r"\s+(.+)$",
    re.IGNORECASE
)


SUBSECTION_FULL_PATTERN = re.compile(
    r"^(\d+\.\d+(?:\.\d+)?)\s+(.+)$",
    re.IGNORECASE
)


SUBSECTION_NUMBER_ONLY_PATTERN = re.compile(
    r"^(\d+\.\d+(?:\.\d+)?)$"
)


END_SECTION_PATTERN = re.compile(
    r"^END\s+OF\s+SECTION\b",
    re.IGNORECASE
)


# ============================================================
# CLAUSE MARKERS AND DEPTHS
#
# depth 1 = A. B. C.
# depth 2 = 1. 2. 3.
# depth 3 = a. b. c.
# depth 4 = 1) 2) 3)
# ============================================================

UPPER_MARKER = re.compile(
    r"^[A-Z]\.$"
)

NUMBER_DOT_MARKER = re.compile(
    r"^\d+\.$"
)

LOWER_DOT_MARKER = re.compile(
    r"^[a-z]\.$"
)

NUMBER_PAREN_MARKER = re.compile(
    r"^\d+\)$"
)

LOWER_PAREN_MARKER = re.compile(
    r"^[a-z]\)$"
)


STANDALONE_MARKER_PATTERN = re.compile(
    r"^(?:"
    r"[A-Z]\."
    r"|[a-z]\."
    r"|\d+\."
    r"|\d+\)"
    r"|[a-z]\)"
    r")$"
)


INLINE_MARKER_PATTERN = re.compile(
    r"^("
    r"[A-Z]\."
    r"|[a-z]\."
    r"|\d+\."
    r"|\d+\)"
    r"|[a-z]\)"
    r")\s+(.+)$"
)


def get_marker_depth(marker):

    marker = marker.strip()

    if UPPER_MARKER.fullmatch(marker):
        return 1

    if NUMBER_DOT_MARKER.fullmatch(marker):
        return 2

    if LOWER_DOT_MARKER.fullmatch(marker):
        return 3

    if (
        NUMBER_PAREN_MARKER.fullmatch(marker)
        or LOWER_PAREN_MARKER.fullmatch(marker)
    ):
        return 4

    return 0


# ============================================================
# FOOTER DETECTION
# ============================================================

def is_footer_block(text):
    """
    A footer must contain:

    - a specification date
    - SECTION xx xxxx - PAGE x

    BID SET is not required, so this can support other
    specification PDFs with a similar footer structure.
    """

    flat = flatten_text(text)

    if not DATE_PATTERN.search(flat):
        return False

    if not SECTION_PAGE_PATTERN.search(flat):
        return False

    return True


# ============================================================
# EXTRACT PAGE METADATA FROM FOOTER
# ============================================================

def extract_footer_metadata(footer_text):

    lines = [
        line.strip()
        for line in clean_text(
            footer_text
        ).splitlines()
        if line.strip()
    ]

    metadata = {
        "project_name": "",
        "specification_name": "",
        "specification_date": "",
        "spec_section": "",
        "spec_page": ""
    }

    date_index = None

    # --------------------------------------------------------
    # DATE
    # --------------------------------------------------------

    for index, line in enumerate(lines):

        match = DATE_PATTERN.search(line)

        if match:

            metadata[
                "specification_date"
            ] = match.group(0).upper()

            date_index = index
            break

    # --------------------------------------------------------
    # SECTION AND SPECIFICATION PAGE
    # --------------------------------------------------------

    for line in lines:

        match = SECTION_PAGE_PATTERN.search(
            line
        )

        if match:

            metadata["spec_section"] = (
                match.group(1)
                + " "
                + match.group(2)
            )

            metadata["spec_page"] = (
                match.group(3)
            )

            break

    # --------------------------------------------------------
    # PROJECT NAME
    #
    # Last line before the date in the footer.
    # --------------------------------------------------------

    if date_index is not None:

        candidates = []

        for index in range(
            0,
            date_index
        ):

            candidate = lines[index].strip()

            if candidate:
                candidates.append(candidate)

        if candidates:

            metadata["project_name"] = (
                candidates[-1].upper()
            )

    # --------------------------------------------------------
    # SPECIFICATION NAME
    #
    # First meaningful line after the date and before
    # BID SET or SECTION xx xxxx - PAGE x.
    # --------------------------------------------------------

    if date_index is not None:

        for index in range(
            date_index + 1,
            len(lines)
        ):

            candidate = lines[index].strip()

            if not candidate:
                continue

            upper = candidate.upper()

            if upper == "BID SET":
                continue

            if SECTION_PAGE_PATTERN.search(
                candidate
            ):
                break

            if "VCBO" in upper:
                continue

            metadata["specification_name"] = upper
            break

    return metadata


# ============================================================
# RELATED SECTION EXTRACTION
#
# This only preserves explicit source references.
# It does not interpret the requirement.
# ============================================================

def extract_related_sections(text):

    matches = re.findall(
        r"\bSection\s+"
        r"(\d{2})\s*(\d{4})\b",
        text,
        flags=re.IGNORECASE
    )

    values = []

    for division, number in matches:

        section = (
            division
            + " "
            + number
        )

        if section not in values:
            values.append(section)

    return "; ".join(values)


# ============================================================
# SPLIT LINES INTO STRUCTURAL EVENTS
# ============================================================

def parse_block_events(text):
    """
    Parses structural elements even when PyMuPDF puts several
    elements into one block.

    Example block:

        2.1
        PIPES AND FITTINGS
        A.
        Provide piping materials...

    becomes:

        subsection:
        2.1 PIPES AND FITTINGS

        clause:
        marker A.
        content Provide piping materials...
    """

    lines = [
        line.strip()
        for line in clean_text(
            text
        ).splitlines()
        if line.strip()
    ]

    events = []

    index = 0

    current_marker = ""
    current_content = []

    def flush_clause():

        nonlocal current_marker
        nonlocal current_content

        if current_content:

            events.append({
                "event_type": "clause",
                "marker": current_marker,
                "content": flatten_text(
                    " ".join(current_content)
                )
            })

        current_marker = ""
        current_content = []

    while index < len(lines):

        line = lines[index]

        # ----------------------------------------------------
        # PART HEADING
        # ----------------------------------------------------

        part_match = PART_PATTERN.fullmatch(
            line
        )

        if part_match:

            flush_clause()

            events.append({
                "event_type": "part",
                "value": (
                    "PART "
                    + part_match.group(1).upper()
                    + " "
                    + part_match.group(2).upper()
                )
            })

            index += 1
            continue

        # ----------------------------------------------------
        # SUBSECTION ON ONE LINE
        #
        # 2.1 PIPES AND FITTINGS
        # ----------------------------------------------------

        subsection_match = (
            SUBSECTION_FULL_PATTERN.fullmatch(
                line
            )
        )

        if subsection_match:

            flush_clause()

            events.append({
                "event_type": "subsection",
                "value": (
                    subsection_match.group(1)
                    + " "
                    + subsection_match.group(2).strip()
                )
            })

            index += 1
            continue

        # ----------------------------------------------------
        # SUBSECTION NUMBER AND TITLE ON SEPARATE LINES
        #
        # 2.1
        # PIPES AND FITTINGS
        # ----------------------------------------------------

        subsection_number_match = (
            SUBSECTION_NUMBER_ONLY_PATTERN.fullmatch(
                line
            )
        )

        if (
            subsection_number_match
            and index + 1 < len(lines)
        ):

            next_line = lines[index + 1]

            # Do not use another marker as the title.
            if not STANDALONE_MARKER_PATTERN.fullmatch(
                next_line
            ):

                flush_clause()

                events.append({
                    "event_type": "subsection",
                    "value": (
                        subsection_number_match.group(1)
                        + " "
                        + next_line
                    )
                })

                index += 2
                continue

        # ----------------------------------------------------
        # END OF SECTION
        # ----------------------------------------------------

        if END_SECTION_PATTERN.fullmatch(
            line
        ):

            flush_clause()

            events.append({
                "event_type": "end_section",
                "value": line
            })

            index += 1
            continue

        # ----------------------------------------------------
        # STANDALONE CLAUSE MARKER
        #
        # A.
        # 1.
        # a.
        # 1)
        # ----------------------------------------------------

        if STANDALONE_MARKER_PATTERN.fullmatch(
            line
        ):

            flush_clause()

            current_marker = line

            index += 1
            continue

        # ----------------------------------------------------
        # INLINE CLAUSE MARKER
        #
        # A. Provide piping materials...
        # 1. Locations: Below grade
        # a. DuPont...
        # ----------------------------------------------------

        inline_match = INLINE_MARKER_PATTERN.fullmatch(
            line
        )

        if inline_match:

            flush_clause()

            current_marker = (
                inline_match.group(1)
            )

            current_content = [
                inline_match.group(2)
            ]

            index += 1
            continue

        # ----------------------------------------------------
        # NORMAL CONTINUATION TEXT
        # ----------------------------------------------------

        current_content.append(line)

        index += 1

    flush_clause()

    return events


# ============================================================
# CREATE COMPLETE CLAUSE TEXT
# ============================================================

def make_full_clause(marker, content):

    marker = marker.strip()
    content = flatten_text(content)

    if marker and content:
        return marker + " " + content

    if content:
        return content

    return marker


# ============================================================
# OPEN PDF
# ============================================================

doc = pymupdf.open(
    PDF_FILE
)


# ============================================================
# FIRST PASS:
# COLLECT ALL STRUCTURAL CLAUSES
# ============================================================

clauses = []


current_part = ""
current_subsection = ""

previous_section = ""


for pdf_page_number, page in enumerate(
    doc,
    start=1
):

    raw_blocks = page.get_text(
        "blocks",
        sort=True
    )

    page_blocks = []

    for block_number, block in enumerate(
        raw_blocks,
        start=1
    ):

        x0, y0, x1, y1, raw_text = (
            block[:5]
        )

        text = clean_text(raw_text)

        if not text:
            continue

        page_blocks.append({
            "block_id": block_number,
            "text": text,
            "x0": round(x0, 2),
            "y0": round(y0, 2),
            "x1": round(x1, 2),
            "y1": round(y1, 2)
        })

    # --------------------------------------------------------
    # FOOTER METADATA
    # --------------------------------------------------------

    footer_text = ""

    for block in page_blocks:

        if is_footer_block(
            block["text"]
        ):

            footer_text = block["text"]
            break

    if footer_text:

        metadata = extract_footer_metadata(
            footer_text
        )

    else:

        metadata = {
            "project_name": "",
            "specification_name": "",
            "specification_date": "",
            "spec_section": "",
            "spec_page": ""
        }

    # --------------------------------------------------------
    # RESET WHEN SPECIFICATION CHANGES
    # --------------------------------------------------------

    current_section = metadata[
        "spec_section"
    ]

    if (
        previous_section
        and current_section
        and current_section != previous_section
    ):

        current_part = ""
        current_subsection = ""

    if current_section:
        previous_section = current_section

    # --------------------------------------------------------
    # DEBUG
    # --------------------------------------------------------

    print("\n---------------------------------------")
    print(f"PDF PAGE {pdf_page_number}")

    print(
        "Project:",
        metadata["project_name"]
    )

    print(
        "Specification:",
        metadata["specification_name"]
    )

    print(
        "Section:",
        metadata["spec_section"]
    )

    print(
        "Specification Page:",
        metadata["spec_page"]
    )

    # --------------------------------------------------------
    # PROCESS BLOCKS
    # --------------------------------------------------------

    for block in page_blocks:

        text = block["text"]
        flat = flatten_text(text)

        # Skip footer.
        if is_footer_block(text):
            continue

        # Skip the main section heading.
        if SECTION_HEADER_PATTERN.search(flat):
            continue

        events = parse_block_events(
            text
        )

        for event in events:

            event_type = event[
                "event_type"
            ]

            # ------------------------------------------------
            # PART
            # ------------------------------------------------

            if event_type == "part":

                current_part = event[
                    "value"
                ]

                current_subsection = ""

                continue

            # ------------------------------------------------
            # SUBSECTION
            # ------------------------------------------------

            if event_type == "subsection":

                current_subsection = event[
                    "value"
                ]

                continue

            # ------------------------------------------------
            # END SECTION
            # ------------------------------------------------

            if event_type == "end_section":

                current_part = ""
                current_subsection = ""

                continue

            # ------------------------------------------------
            # CLAUSE
            # ------------------------------------------------

            marker = event.get(
                "marker",
                ""
            )

            content = event.get(
                "content",
                ""
            )

            depth = get_marker_depth(
                marker
            )

            # Unmarked paragraphs are treated as leaf text.
            # Depth 5 is used internally so they appear below
            # the currently active hierarchy.
            if depth == 0:
                depth = 5

            full_clause = make_full_clause(
                marker,
                content
            )

            clauses.append({

                "project_name":
                    metadata["project_name"],

                "specification_name":
                    metadata[
                        "specification_name"
                    ],

                "specification_date":
                    metadata[
                        "specification_date"
                    ],

                "spec_section":
                    metadata["spec_section"],

                "part":
                    current_part,

                "subsection":
                    current_subsection,

                "marker":
                    marker,

                "depth":
                    depth,

                "full_clause":
                    full_clause,

                "content":
                    content,

                "spec_page":
                    metadata["spec_page"],

                "pdf_page":
                    pdf_page_number,

                "block_id":
                    block["block_id"],

                "x0":
                    block["x0"],

                "y0":
                    block["y0"],

                "x1":
                    block["x1"],

                "y1":
                    block["y1"]
            })


doc.close()


# ============================================================
# SECOND PASS:
# DETERMINE WHICH CLAUSES ARE PARENTS AND WHICH ARE LEAVES
# ============================================================

rows = []

active_parents = {
    1: "",
    2: "",
    3: "",
    4: ""
}


def same_hierarchy_scope(
    current_clause,
    next_clause
):

    if next_clause is None:
        return False

    return (
        current_clause["spec_section"]
        == next_clause["spec_section"]
        and current_clause["part"]
        == next_clause["part"]
        and current_clause["subsection"]
        == next_clause["subsection"]
    )


row_number = 1


for index, clause in enumerate(
    clauses
):

    depth = clause["depth"]

    next_clause = None

    if index + 1 < len(clauses):
        next_clause = clauses[
            index + 1
        ]

    # --------------------------------------------------------
    # RESET ACTIVE PARENTS WHEN SCOPE CHANGES
    # --------------------------------------------------------

    if index == 0:

        previous_clause = None

    else:

        previous_clause = clauses[
            index - 1
        ]

    if (
        previous_clause is None
        or previous_clause["spec_section"]
        != clause["spec_section"]
        or previous_clause["part"]
        != clause["part"]
        or previous_clause["subsection"]
        != clause["subsection"]
    ):

        active_parents = {
            1: "",
            2: "",
            3: "",
            4: ""
        }

    # --------------------------------------------------------
    # DOES THIS CLAUSE HAVE A DIRECT OR INDIRECT CHILD?
    #
    # A child immediately follows at a deeper depth within the
    # same Section / Part / Subsection.
    # --------------------------------------------------------

    has_child = False

    if same_hierarchy_scope(
        clause,
        next_clause
    ):

        next_depth = next_clause[
            "depth"
        ]

        if next_depth > depth:

            has_child = True

    # --------------------------------------------------------
    # PARENT CLAUSE
    #
    # Store parent in its hierarchy level but do not create a
    # text row yet.
    # --------------------------------------------------------

    if has_child and depth <= 4:

        active_parents[
            depth
        ] = clause[
            "full_clause"
        ]

        # Clear all deeper hierarchy levels.
        for deeper_depth in range(
            depth + 1,
            5
        ):

            active_parents[
                deeper_depth
            ] = ""

        continue

    # --------------------------------------------------------
    # LEAF CLAUSE
    #
    # The deepest/final clause goes only into text.
    #
    # Its own level column must remain blank.
    # Only its parents appear in hierarchy columns.
    # --------------------------------------------------------

    if depth <= 4:

        level_a = (
            active_parents[1]
            if depth > 1
            else ""
        )

        level_1 = (
            active_parents[2]
            if depth > 2
            else ""
        )

        level_2 = (
            active_parents[3]
            if depth > 3
            else ""
        )

        level_3 = (
            active_parents[4]
            if depth > 4
            else ""
        )

    else:

        # Unmarked leaf text inherits all active parents.
        level_a = active_parents[1]
        level_1 = active_parents[2]
        level_2 = active_parents[3]
        level_3 = active_parents[4]

    leaf_text = clause[
        "full_clause"
    ]

    related_section = (
        extract_related_sections(
            leaf_text
        )
    )

    rows.append({

        "row_id":
            f"BLOCK-{row_number:06d}",

        "project_name":
            clause["project_name"],

        "specification_name":
            clause["specification_name"],

        "specification_date":
            clause["specification_date"],

        "spec_section":
            clause["spec_section"],

        "part":
            clause["part"],

        "subsection":
            clause["subsection"],

        "level_a":
            level_a,

        "level_1":
            level_1,

        "level_2":
            level_2,

        "level_3":
            level_3,

        "text":
            leaf_text,

        "exact_text":
            leaf_text,

        "related_section":
            related_section,

        "spec_page":
            clause["spec_page"],

        "pdf_page":
            clause["pdf_page"],

        "block_id":
            clause["block_id"],

        "leaf_depth":
            depth,

        "x0":
            clause["x0"],

        "y0":
            clause["y0"],

        "x1":
            clause["x1"],

        "y1":
            clause["y1"]
    })

    row_number += 1

    # --------------------------------------------------------
    # THE LEAF REPLACES ANY PREVIOUS ACTIVE CLAUSE AT ITS LEVEL
    #
    # This prepares for following sibling or child clauses.
    # --------------------------------------------------------

    if depth <= 4:

        active_parents[
            depth
        ] = clause[
            "full_clause"
        ]

        for deeper_depth in range(
            depth + 1,
            5
        ):

            active_parents[
                deeper_depth
            ] = ""


# ============================================================
# FINAL COLUMN ORDER
# ============================================================

columns = [
    "row_id",
    "project_name",
    "specification_name",
    "specification_date",
    "spec_section",
    "part",
    "subsection",
    "level_a",
    "level_1",
    "level_2",
    "level_3",
    "text",
    "exact_text",
    "related_section",
    "spec_page",
    "pdf_page",
    "block_id",
    "leaf_depth",
    "x0",
    "y0",
    "x1",
    "y1"
]


output_df = pd.DataFrame(
    rows,
    columns=columns
)


# ============================================================
# REMOVE EXACT DUPLICATES
# ============================================================

if not output_df.empty:

    output_df = output_df.drop_duplicates(
        subset=[
            "spec_section",
            "part",
            "subsection",
            "level_a",
            "level_1",
            "level_2",
            "level_3",
            "text",
            "pdf_page"
        ]
    ).reset_index(drop=True)

    output_df["row_id"] = [
        f"BLOCK-{number:06d}"
        for number in range(
            1,
            len(output_df) + 1
        )
    ]


# ============================================================
# SAVE CSV
# ============================================================

output_df.to_csv(
    OUTPUT_FILE,
    index=False,
    encoding="utf-8-sig"
)


# ============================================================
# SUMMARY
# ============================================================

print("\n")
print("=" * 72)

print(
    "LEAF-LEVEL HIERARCHICAL PDF EXTRACTION COMPLETE"
)

print("=" * 72)

print(
    f"Input PDF: {PDF_FILE}"
)

print(
    f"Leaf rows extracted: {len(output_df)}"
)

print(
    f"Saved to: {OUTPUT_FILE}"
)


if not output_df.empty:

    print(
        "\nLeaf rows by Part:\n"
    )

    print(
        output_df["part"]
        .value_counts()
    )

    print(
        "\nLeaf rows by depth:\n"
    )

    print(
        output_df["leaf_depth"]
        .value_counts()
        .sort_index()
    )

    print(
        "\nHierarchy preview:\n"
    )

    preview_columns = [
        "spec_section",
        "part",
        "subsection",
        "level_a",
        "level_1",
        "level_2",
        "level_3",
        "text",
        "pdf_page"
    ]

    print(
        output_df[
            preview_columns
        ]
        .head(40)
        .to_string(index=False)
    )


print("\n")
print("=" * 72)