import re
import unicodedata
from pathlib import Path

import pandas as pd

# FILE SETTINGS

SPECIFICATION_EXTRACTION_CSV = "extracted_blocks.csv"

DRAWING_EXTRACTION_CSV = "automatic_requirements (8).csv"

OUTPUT_FILE = "Final_Text_Extraction.csv"

# DRAWING SCOPE COLUMNS

DRAWING_TOPIC_COLUMN = "Topic / Property"

DRAWING_SECTION_COLUMN = "BID SET Section"

# VALID SPECIFICATION PARTS

VALID_PART_PATTERN = (
    r"^PART\s*(?:-|:)?\s*"
    r"(?:1|2|3|I|II|III)\b"
)

# REQUIRED SPECIFICATION COLUMNS

SPEC_REQUIRED_COLUMNS = [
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
    "leaf_depth"
]

# OUTPUT COLUMNS

OUTPUT_COLUMNS = [
    "ID",
    "Drawing Topic / Property",
    "BID SET Section",
    "Match Source",
    "Category",
    "Project Name",
    "Specification Name",
    "Specification Date",
    "Section",
    "Part",
    "Subsection",
    "Level A",
    "Level 1",
    "Level 2",
    "Level 3",
    "Topic / Property",
    "Requirement",
    "Conditions",
    "Source Text",
    "PDF Page",
    "Referenced Section"
]

# BASIC TEXT HELPERS

def safe_text(value):

    if value is None:
        return ""

    if pd.isna(value):
        return ""

    return str(value).strip()


def normalize_text(value):

    text = safe_text(value)

    if not text:
        return ""

    text = unicodedata.normalize(
        "NFKC",
        text
    )

    replacements = {
        "‚Äì": "-",
        "‚Äî": "-",
        "â€“": "-",
        "â€”": "-",
        "‐": "-",
        "–": "-",
        "—": "-",
        "“": '"',
        "”": '"',
        "’": "'",
        "\u00a0": " ",
        "\u200b": ""
    }

    for old_value, new_value in replacements.items():

        text = text.replace(
            old_value,
            new_value
        )

    # R- 30 -> R-30
    text = re.sub(
        r"\bR-\s*(\d+)",
        r"R-\1",
        text,
        flags=re.IGNORECASE
    )

    # ASTM C 612 -> ASTM C612
    text = re.sub(
        r"\bASTM\s+([A-Z])\s+(\d+)",
        r"ASTM \1\2",
        text,
        flags=re.IGNORECASE
    )

    # ICC A 117 . 1 -> ICC A117.1
    text = re.sub(
        r"\bICC\s+A\s*117\s*\.\s*1\b",
        "ICC A117.1",
        text,
        flags=re.IGNORECASE
    )

    text = re.sub(
        r"\bICC\s+A117\s*\.\s*1\b",
        "ICC A117.1",
        text,
        flags=re.IGNORECASE
    )

    text = re.sub(
        r"\bANSI\s+A\s*117\s*\.\s*1\b",
        "ANSI A117.1",
        text,
        flags=re.IGNORECASE
    )

    # self- locking -> self-locking
    text = re.sub(
        r"\b([A-Za-z]+)-\s+([A-Za-z]+)\b",
        r"\1-\2",
        text
    )

    text = re.sub(
        r"\s+",
        " ",
        text
    ).strip()

    return text


def normalize_for_comparison(value):

    text = normalize_text(
        value
    ).lower()

    text = re.sub(
        r"[^a-z0-9.+/-]+",
        " ",
        text
    )

    text = re.sub(
        r"\s+",
        " ",
        text
    ).strip()

    return text


def remove_duplicate_sentences(value):

    text = normalize_text(
        value
    )

    if not text:
        return ""

    sentences = re.split(
        r"(?<=[.!?])\s+",
        text
    )

    unique_sentences = []
    seen = set()

    for sentence in sentences:

        sentence = normalize_text(
            sentence
        )

        if not sentence:
            continue

        key = normalize_for_comparison(
            sentence
        )

        if not key:
            continue

        if key in seen:
            continue

        seen.add(key)

        unique_sentences.append(
            sentence
        )

    return " ".join(
        unique_sentences
    )

# REMOVE CLAUSE MARKER

def remove_marker(value):

    value = normalize_text(
        value
    )

    return re.sub(
        r"^(?:"
        r"[A-Z]\."
        r"|[a-z]\."
        r"|\d+\."
        r"|\d+\)"
        r"|[a-z]\)"
        r"|\(\d+\)"
        r"|\([a-z]\)"
        r")\s*",
        "",
        value
    ).strip()

# NON-SEARCHABLE GENERIC WORDS
# These words never create a match by themselves.

IGNORED_SCOPE_WORDS = {
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "bid",
    "by",
    "cross",
    "detail",
    "details",
    "diagram",
    "diagrams",
    "drawing",
    "drawings",
    "elevation",
    "elevations",
    "for",
    "from",
    "general",
    "in",
    "is",
    "material",
    "materials",
    "of",
    "on",
    "or",
    "overall",
    "page",
    "pages",
    "plan",
    "plans",
    "reference",
    "references",
    "section",
    "sections",
    "set",
    "sheet",
    "sheets",
    "the",
    "to",
    "with"
}

# CONSTRUCTION-SPECIFICATION CONCEPTS

CONSTRUCTION_CONCEPTS = {

    "wall": {
        "wall",
        "walls",
        "wall type",
        "wall types",
        "wall assembly",
        "wall assemblies",
        "wall system",
        "wall systems",
        "wall construction",
        "wall framing",
        "curtain wall",
        "curtain walls",
        "exterior wall",
        "interior wall",
        "non-loadbearing wall",
        "loadbearing wall",
        "partition",
        "partitions"
    },

    "dimension": {
        "dimension",
        "dimensions",
        "dimensional",
        "size",
        "sizes",
        "width",
        "height",
        "depth",
        "thickness",
        "diameter",
        "spacing",
        "clearance",
        "length"
    },

    "insulation": {
        "insulation",
        "insulating",
        "insulated",
        "thermal insulation",
        "roof insulation",
        "wall insulation",
        "board insulation",
        "rigid insulation",
        "batt insulation",
        "blanket insulation",
        "foam insulation",
        "polyisocyanurate",
        "polyiso",
        "iso board",
        "mineral wool",
        "fiberglass",
        "glass fiber"
    },

    "roof": {
        "roof",
        "roofs",
        "roofing",
        "roof deck",
        "roof decks",
        "roof system",
        "roof systems",
        "roof assembly",
        "roof assemblies",
        "roof membrane",
        "membrane roofing",
        "pvc roofing"
    },

    "door": {
        "door",
        "doors",
        "door type",
        "door types",
        "door opening",
        "door openings",
        "door frame",
        "door frames",
        "door hardware"
    },

    "window": {
        "window",
        "windows",
        "window type",
        "window types",
        "window opening",
        "window openings",
        "window system",
        "glazing",
        "fenestration"
    },

    "floor": {
        "floor",
        "floors",
        "flooring",
        "floor type",
        "floor types",
        "floor finish",
        "floor finishes",
        "floor assembly",
        "floor assemblies",
        "slab",
        "slabs"
    },

    "ceiling": {
        "ceiling",
        "ceilings",
        "ceiling type",
        "ceiling types",
        "ceiling system",
        "ceiling systems"
    },

    "finish": {
        "finish",
        "finishes",
        "finished",
        "coating",
        "coatings",
        "paint",
        "painting"
    },

    "fire": {
        "fire",
        "fire resistance",
        "fire-resistant",
        "fire rated",
        "fire-rated",
        "firestopping",
        "fire stopping",
        "fire barrier",
        "fire barriers"
    },

    "foundation": {
        "foundation",
        "foundations",
        "footing",
        "footings",
        "foundation wall",
        "foundation walls"
    },

    "structural": {
        "structural",
        "structure",
        "framing",
        "structural framing",
        "load bearing",
        "load-bearing"
    },

    "waterproofing": {
        "waterproofing",
        "waterproof",
        "moisture barrier",
        "water barrier",
        "vapor barrier",
        "vapor retarder"
    }
}

# PHRASE MATCHING

def contains_phrase(
    normalized_context,
    phrase
):

    context = (
        " "
        + normalize_for_comparison(
            normalized_context
        )
        + " "
    )

    phrase_key = normalize_for_comparison(
        phrase
    )

    if not phrase_key:
        return False

    return (
        " " + phrase_key + " "
        in context
    )


def unique_phrases(values):

    results = []
    seen = set()

    for value in values:

        value = normalize_text(
            value
        ).lower()

        if not value:
            continue

        key = normalize_for_comparison(
            value
        )

        if not key:
            continue

        if key in seen:
            continue

        seen.add(key)

        results.append(value)

    return results

# BUILD ONE CONSTRUCTION CONCEPT GROUP

def build_concept_group(
    concept_text
):

    original = normalize_text(
        concept_text
    )

    normalized = normalize_for_comparison(
        original
    )

    phrases = []

    # KNOWN COMPLETE PHRASES

    if normalized == "insulation material":

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "insulation"
            ]
        )

    elif normalized in {
        "overall roof plan",
        "roof plan"
    }:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "roof"
            ]
        )

    elif normalized in {
        "wall sections",
        "wall section",
        "wall reference",
        "wall cross reference",
        "wall reference cross reference"
    }:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "wall"
            ]
        )

    elif normalized in {
        "wall type",
        "wall types"
    }:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "wall"
            ]
        )

    # WORD-BASED CONSTRUCTION CONCEPTS

    words = re.findall(
        r"[a-z0-9]+",
        normalized
    )

    if "insulation" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "insulation"
            ]
        )

    if "roof" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "roof"
            ]
        )

    if "wall" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "wall"
            ]
        )

    if any(
        word in words
        for word in [
            "dimension",
            "dimensions",
            "dimensional"
        ]
    ):

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "dimension"
            ]
        )

    if "door" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "door"
            ]
        )

    if "window" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "window"
            ]
        )

    if "floor" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "floor"
            ]
        )

    if "ceiling" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "ceiling"
            ]
        )

    if any(
        word in words
        for word in [
            "finish",
            "finishes",
            "paint",
            "painting"
        ]
    ):

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "finish"
            ]
        )

    if "fire" in words:

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "fire"
            ]
        )

    if any(
        word in words
        for word in [
            "foundation",
            "foundations",
            "footing",
            "footings"
        ]
    ):

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "foundation"
            ]
        )

    if any(
        word in words
        for word in [
            "structural",
            "structure",
            "framing"
        ]
    ):

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "structural"
            ]
        )

    if any(
        word in words
        for word in [
            "waterproofing",
            "waterproof",
            "vapor",
            "moisture"
        ]
    ):

        phrases.extend(
            CONSTRUCTION_CONCEPTS[
                "waterproofing"
            ]
        )

    # OTHER MEANINGFUL CONSTRUCTION WORDS

    known_concept_words = {
        "insulation",
        "roof",
        "wall",
        "dimension",
        "dimensions",
        "dimensional",
        "door",
        "window",
        "floor",
        "ceiling",
        "finish",
        "finishes",
        "paint",
        "painting",
        "fire",
        "foundation",
        "foundations",
        "footing",
        "footings",
        "structural",
        "structure",
        "framing",
        "waterproofing",
        "waterproof",
        "vapor",
        "moisture"
    }

    for word in words:

        if word in IGNORED_SCOPE_WORDS:
            continue

        if word in known_concept_words:
            continue

        if len(word) <= 2:
            continue

        if word.isdigit():
            continue

        phrases.append(word)

        # Basic singular/plural support.
        if word.endswith("s") and len(word) > 3:

            phrases.append(
                word[:-1]
            )

        elif not word.endswith("s"):

            phrases.append(
                word + "s"
            )

    phrases = unique_phrases(
        phrases
    )

    return {
        "original": original,
        "phrases": phrases
    }

# BUILD SCOPE SIDE
# DIMENSION + WALL TYPE:
# dimension group AND wall group

def build_scope_groups(
    value
):

    value = normalize_text(
        value
    )

    if not value:
        return []

    pieces = re.split(
        r"\s*\+\s*"
        r"|\s+\bAND\b\s+",
        value,
        flags=re.IGNORECASE
    )

    pieces = [
        piece.strip()
        for piece in pieces
        if piece.strip()
    ]

    groups = []

    for piece in pieces:

        group = build_concept_group(
            piece
        )

        if group["phrases"]:

            groups.append(group)

    return groups

# SCORE ONE CONCEPT GROUP

def match_concept_group(
    context,
    group
):

    matched_phrases = []

    for phrase in group[
        "phrases"
    ]:

        if contains_phrase(
            context,
            phrase
        ):

            matched_phrases.append(
                phrase
            )

    if not matched_phrases:

        return {
            "matched": False,
            "score": 0.0,
            "phrases": []
        }

    longest_phrase_words = max(
        len(
            normalize_for_comparison(
                phrase
            ).split()
        )
        for phrase in matched_phrases
    )

    score = (
        25.0
        + min(
            longest_phrase_words * 15.0,
            60.0
        )
    )

    return {
        "matched": True,
        "score": score,
        "phrases": matched_phrases
    }

# MATCH A SCOPE SIDE
# Every group must match.
# For DIMENSION + WALL TYPE:
# dimension group must match AND wall group must match.

def match_scope_groups(
    context,
    groups
):

    if not groups:

        return {
            "matched": False,
            "score": 0.0,
            "details": []
        }

    total_score = 0.0
    details = []

    for group in groups:

        result = match_concept_group(
            context,
            group
        )

        if not result[
            "matched"
        ]:

            return {
                "matched": False,
                "score": 0.0,
                "details": []
            }

        total_score += result[
            "score"
        ]

        details.append({

            "concept":
                group["original"],

            "phrases":
                result["phrases"]
        })

    return {
        "matched": True,
        "score": total_score,
        "details": details
    }

# FORMAT MATCH DETAILS

def format_match_details(
    result
):

    descriptions = []

    for detail in result[
        "details"
    ]:

        descriptions.append(
            detail["concept"]
            + ": "
            + ", ".join(
                detail["phrases"]
            )
        )

    return " | ".join(
        descriptions
    )

# LOAD DRAWING SCOPES

def load_drawing_scopes():

    path = Path(
        DRAWING_EXTRACTION_CSV
    )

    if not path.exists():

        raise FileNotFoundError(
            "Drawing extraction CSV not found:\n"
            + str(path.resolve())
        )

    drawing_df = pd.read_csv(
        path,
        dtype=str,
        keep_default_na=False,
        encoding="utf-8-sig"
    )

    required_columns = [
        DRAWING_TOPIC_COLUMN,
        DRAWING_SECTION_COLUMN
    ]

    missing = [
        column
        for column in required_columns
        if column not in drawing_df.columns
    ]

    if missing:

        raise ValueError(
            "Drawing CSV is missing:\n"
            + ", ".join(missing)
        )

    scopes = []
    seen = set()

    for _, row in drawing_df.iterrows():

        topic = normalize_text(
            row[
                DRAWING_TOPIC_COLUMN
            ]
        )

        bid_section = normalize_text(
            row[
                DRAWING_SECTION_COLUMN
            ]
        )

        if not topic and not bid_section:
            continue

        scope_key = (
            normalize_for_comparison(
                topic
            ),
            normalize_for_comparison(
                bid_section
            )
        )

        if scope_key in seen:
            continue

        seen.add(scope_key)

        scopes.append({

            "drawing_topic":
                topic,

            "bid_set_section":
                bid_section,

            "topic_groups":
                build_scope_groups(
                    topic
                ),

            "bid_section_groups":
                build_scope_groups(
                    bid_section
                )
        })

    if not scopes:

        raise ValueError(
            "No usable drawing scope rows were found."
        )

    print(
        "Drawing rows:",
        len(drawing_df)
    )

    print(
        "Unique drawing scope pairs:",
        len(scopes)
    )

    return scopes

# LOAD SPECIFICATION EXTRACTION

def load_specification_extraction():

    path = Path(
        SPECIFICATION_EXTRACTION_CSV
    )

    if not path.exists():

        raise FileNotFoundError(
            "Specification extraction not found:\n"
            + str(path.resolve())
        )

    df = pd.read_csv(
        path,
        dtype=str,
        keep_default_na=False,
        encoding="utf-8-sig"
    )

    missing = [
        column
        for column in SPEC_REQUIRED_COLUMNS
        if column not in df.columns
    ]

    if missing:

        raise ValueError(
            "extracted_blocks.csv is missing:\n"
            + ", ".join(missing)
        )

    df["_pdf_page"] = pd.to_numeric(
        df["pdf_page"],
        errors="coerce"
    )

    df["_block_id"] = pd.to_numeric(
        df["block_id"],
        errors="coerce"
    )

    df = (
        df
        .sort_values(
            by=[
                "_pdf_page",
                "_block_id"
            ],
            na_position="last"
        )
        .reset_index(drop=True)
    )

    return df

# BUILD MATCHING CONTEXT
# ONLY THESE COLUMNS ARE USED TO MATCH:
# project_name # specification_name # specification_date # spec_section # part # subsection # level_a # level_1 # level_2 # level_3
# text and exact_text are NOT used for matching.

def build_spec_match_context(row):

    values = [
        safe_text(
            row["project_name"]
        ),
        safe_text(
            row["specification_name"]
        ),
        safe_text(
            row["specification_date"]
        ),
        safe_text(
            row["spec_section"]
        ),
        safe_text(
            row["part"]
        ),
        safe_text(
            row["subsection"]
        ),
        safe_text(
            row["level_a"]
        ),
        safe_text(
            row["level_1"]
        ),
        safe_text(
            row["level_2"]
        ),
        safe_text(
            row["level_3"]
        )
    ]

    return normalize_text(
        " ".join(
            value
            for value in values
            if value
        )
    )

# FIND ONE WINNING DRAWING SCOPE
# Priority:
# 1. Check every BID SET Section.
# 2. Select the strongest BID SET Section match.
# 3. If one exists, STOP.
# 4. Only if none exists, check Topic / Property.
# 5. Select the strongest Topic match.
# One specification row returns maximum one scope.

def find_winning_scope(
    row,
    scopes
):

    context = row[
        "_match_context"
    ]

    # FIRST PRIORITY: BID SET SECTION

    best_bid_match = None

    for scope_index, scope in enumerate(
        scopes
    ):

        groups = scope[
            "bid_section_groups"
        ]

        if not groups:
            continue

        result = match_scope_groups(
            context,
            groups
        )

        if not result[
            "matched"
        ]:

            continue

        candidate = {

            "scope_index":
                scope_index,

            "drawing_topic":
                scope[
                    "drawing_topic"
                ],

            "bid_set_section":
                scope[
                    "bid_set_section"
                ],

            "match_source":
                "BID SET Section",

            "score":
                result["score"],

            "reason":
                format_match_details(
                    result
                )
        }

        if best_bid_match is None:

            best_bid_match = candidate

        elif (
            candidate["score"]
            > best_bid_match["score"]
        ):

            best_bid_match = candidate

    # A BID SET Section match wins immediately.
    if best_bid_match is not None:

        return best_bid_match

    # SECOND PRIORITY: TOPIC / PROPERTY

    best_topic_match = None

    for scope_index, scope in enumerate(
        scopes
    ):

        groups = scope[
            "topic_groups"
        ]

        if not groups:
            continue

        result = match_scope_groups(
            context,
            groups
        )

        if not result[
            "matched"
        ]:

            continue

        candidate = {

            "scope_index":
                scope_index,

            "drawing_topic":
                scope[
                    "drawing_topic"
                ],

            "bid_set_section":
                scope[
                    "bid_set_section"
                ],

            "match_source":
                "Topic / Property",

            "score":
                result["score"],

            "reason":
                format_match_details(
                    result
                )
        }

        if best_topic_match is None:

            best_topic_match = candidate

        elif (
            candidate["score"]
            > best_topic_match["score"]
        ):

            best_topic_match = candidate

    return best_topic_match

# REQUIREMENT AND SOURCE TEXT

def get_source_text(row):

    exact_text = normalize_text(
        row["exact_text"]
    )

    text = normalize_text(
        row["text"]
    )

    source = (
        exact_text
        if exact_text
        else text
    )

    return remove_duplicate_sentences(
        source
    )


def get_requirement(row):

    text = normalize_text(
        row["text"]
    )

    text = remove_duplicate_sentences(
        text
    )

    cleaned = remove_marker(
        text
    )

    if not cleaned:
        return ""

    if ":" in cleaned:

        label, body = cleaned.split(
            ":",
            1
        )

        label = label.strip()
        body = body.strip()

        if (
            body
            and len(
                label.split()
            ) <= 10
        ):

            return body

    return cleaned

# TOPIC / PROPERTY

def is_short_topic_heading(value):

    value = normalize_text(
        value
    )

    if not value:
        return False

    if len(
        value.split()
    ) > 10:
        return False

    if value.endswith(
        (
            ".",
            ";"
        )
    ):

        return False

    lower = value.lower()

    action_starters = [
        "provide ",
        "submit ",
        "install ",
        "apply ",
        "verify ",
        "maintain ",
        "comply ",
        "use ",
        "place ",
        "protect ",
        "extend ",
        "remove ",
        "cut ",
        "fit ",
        "retain ",
        "within ",
        "where ",
        "when ",
        "if ",
        "do not ",
        "see "
    ]

    if any(
        lower.startswith(starter)
        for starter in action_starters
    ):

        return False

    return True


def detect_property(
    row,
    requirement
):

    leaf = normalize_text(
        row["text"]
    )

    leaf_clean = remove_marker(
        leaf
    )

    # R-30, R-19, R-38, etc.
    if re.search(
        r"\bR-\s*\d+(?:\.\d+)?\b",
        leaf_clean,
        flags=re.IGNORECASE
    ):

        return "Thermal Resistance"

    # Side heading before colon.
    if ":" in leaf_clean:

        label = (
            leaf_clean
            .split(
                ":",
                1
            )[0]
            .strip()
        )

        if is_short_topic_heading(
            label
        ):

            return label

    hierarchy = " ".join([
        safe_text(
            row["subsection"]
        ),
        safe_text(
            row["level_a"]
        ),
        safe_text(
            row["level_1"]
        ),
        safe_text(
            row["level_2"]
        ),
        safe_text(
            row["level_3"]
        ),
        requirement
    ])

    patterns = [
        (
            r"\bTHICKNESS\b"
            r"|\bDIMENSION\b"
            r"|\bWIDTH\b"
            r"|\bHEIGHT\b"
            r"|\bDEPTH\b"
            r"|\bDIAMETER\b"
            r"|\bSIZE\b"
            r"|\bSPACING\b"
            r"|\bCLEARANCE\b",
            "Thickness / Dimension"
        ),
        (
            r"\bCOMPRESSIVE RESISTANCE\b",
            "Compressive Resistance"
        ),
        (
            r"\bCOMPRESSIVE STRENGTH\b",
            "Compressive Strength"
        ),
        (
            r"\bTHERMAL RESISTANCE\b"
            r"|\bR-VALUE\b"
            r"|\bR-\d+\b",
            "Thermal Resistance"
        ),
        (
            r"\bFLAME SPREAD INDEX\b",
            "Flame Spread Index"
        ),
        (
            r"\bSMOKE DEVELOPED INDEX\b",
            "Smoke Developed Index"
        ),
        (
            r"\bWATER ABSORPTION\b",
            "Water Absorption"
        ),
        (
            r"\bWATER VAPOR PERMEANCE\b",
            "Water Vapor Permeance"
        ),
        (
            r"\bTHERMAL CONDUCTIVITY\b",
            "Thermal Conductivity"
        ),
        (
            r"\bDENSITY\b",
            "Density"
        ),
        (
            r"\bVOLATILE ORGANIC CONTENT\b"
            r"|\bVOC\b",
            "Volatile Organic Content"
        ),
        (
            r"\bMANUFACTURERS?\b"
            r"|\bBASIS OF DESIGN\b"
            r"|\bAVAILABLE PRODUCTS\b",
            "Manufacturer / Product"
        )
    ]

    for pattern, property_name in patterns:

        if re.search(
            pattern,
            hierarchy,
            flags=re.IGNORECASE
        ):

            return property_name

    hierarchy_candidates = [
        row["level_3"],
        row["level_2"],
        row["level_1"],
        row["level_a"]
    ]

    for candidate in hierarchy_candidates:

        candidate = remove_marker(
            candidate
        )

        if not candidate:
            continue

        if ":" in candidate:

            candidate = (
                candidate
                .split(
                    ":",
                    1
                )[0]
                .strip()
            )

        if is_short_topic_heading(
            candidate
        ):

            return candidate

    return "Requirement"

def detect_category(
    row,
    property_name,
    requirement
):

    part = safe_text(
        row["part"]
    ).upper()

    hierarchy_only = " ".join([
        safe_text(
            row["subsection"]
        ),
        safe_text(
            row["level_a"]
        ),
        safe_text(
            row["level_1"]
        ),
        safe_text(
            row["level_2"]
        ),
        safe_text(
            row["level_3"]
        )
    ]).lower()

    performance_properties = {
        "Compressive Resistance",
        "Compressive Strength",
        "Thermal Resistance",
        "Flame Spread Index",
        "Smoke Developed Index",
        "Water Absorption",
        "Water Vapor Permeance",
        "Thermal Conductivity",
        "Density",
        "Volatile Organic Content"
    }

    if property_name in performance_properties:

        return "Performance"

    if property_name == "Thickness / Dimension":

        return "Dimension"

    if property_name == "Manufacturer / Product":

        return "Manufacturer/Product"

    explicit_product_headings = [
        "manufacturers",
        "products",
        "available products",
        "basis of design",
        "approved products",
        "anchor adhesives"
    ]

    if any(
        heading in hierarchy_only
        for heading in explicit_product_headings
    ):

        return "Manufacturer/Product"

    if any(
        term in hierarchy_only
        for term in [
            "submittal",
            "product data",
            "shop drawing",
            "test report",
            "certificate"
        ]
    ):

        return "Submittal"

    if part.startswith(
        "PART 3"
    ):

        combined = (
            hierarchy_only
            + " "
            + requirement.lower()
        )

        if any(
            term in combined
            for term in [
                "protect",
                "protection",
                "damage"
            ]
        ):

            return "Protection"

        return "Installation"

    if part.startswith(
        "PART 1"
    ):

        return "General"

    if any(
        term in property_name.lower()
        for term in [
            "location",
            "application"
        ]
    ):

        return "Application"

    return "Material"

def extract_standards(value):

    text = normalize_text(
        value
    ).upper()

    standards = set()

    patterns = [
        r"\bICC\s+A117\.1\b",
        r"\bANSI\s+A117\.1\b",
        r"\bASTM\s+[A-Z]\d+[A-Z]?"
        r"(?:/[A-Z]\d+[A-Z]?)?\b",
        r"\bNFPA\s+\d+\b",
        r"\bIBC\s+\d{4}\b",
        r"\bADA\b"
    ]

    for pattern in patterns:

        matches = re.findall(
            pattern,
            text,
            flags=re.IGNORECASE
        )

        for match in matches:

            standards.add(
                normalize_text(
                    match
                ).upper()
            )

    return standards

def extract_conditions(row):

    leaf = normalize_text(
        row["text"]
    )

    source_parts = [
        leaf
    ]

    # Inherit only short classification parents.
    for column in [
        "level_a",
        "level_1",
        "level_2",
        "level_3"
    ]:

        parent = remove_marker(
            row[column]
        )

        if not parent:
            continue

        if len(
            parent.split()
        ) > 8:
            continue

        if re.search(
            r"\b("
            r"Type|Class|Classes|Grade|Grades"
            r")\b",
            parent,
            flags=re.IGNORECASE
        ):

            source_parts.append(
                parent
            )

    source = normalize_text(
        " ".join(
            source_parts
        )
    )

    conditions = []

    standards = extract_standards(
        source
    )

    if standards:

        conditions.append(
            "Test/reference: "
            + "; ".join(
                sorted(
                    standards
                )
            )
        )

    condition_patterns = [
        (
            r"\bnot less than\b",
            "not less than"
        ),
        (
            r"\bnot greater than\b",
            "not greater than"
        ),
        (
            r"\bor less\b",
            "or less"
        ),
        (
            r"\bminimum\b",
            "minimum"
        ),
        (
            r"\bmaximum\b",
            "maximum"
        ),
        (
            r"\bnominal\b",
            "nominal"
        ),
        (
            r"\bwhere required\b",
            "where required"
        ),
        (
            r"\bas required\b",
            "as required"
        ),
        (
            r"\bindicated on drawings\b",
            "indicated on drawings"
        ),
        (
            r"\bby total immersion\b",
            "by total immersion"
        ),
        (
            r"\bdesiccant method\b",
            "desiccant method"
        )
    ]

    for pattern, label in condition_patterns:

        if re.search(
            pattern,
            source,
            flags=re.IGNORECASE
        ):

            if label not in conditions:

                conditions.append(label)

    type_matches = re.findall(
        r"\bType\s+"
        r"(?:I{1,3}|IV|V|VI|VII|VIII|IX|"
        r"X|XI|XII)\b",
        source,
        flags=re.IGNORECASE
    )

    for match in type_matches:

        value = normalize_text(
            match
        )

        if value.lower() not in [
            item.lower()
            for item in conditions
        ]:

            conditions.append(value)

    class_matches = re.findall(
        r"\bClass(?:es)?\s+"
        r"[A-Z0-9]+"
        r"(?:-[A-Z0-9]+)*",
        source,
        flags=re.IGNORECASE
    )

    for match in class_matches:

        value = normalize_text(
            match
        )

        if value.lower() not in [
            item.lower()
            for item in conditions
        ]:

            conditions.append(value)

    grade_matches = re.findall(
        r"\bGrades?\s+"
        r"[A-Z0-9]+"
        r"(?:-[A-Z0-9]+)*",
        source,
        flags=re.IGNORECASE
    )

    for match in grade_matches:

        value = normalize_text(
            match
        )

        if value.lower() not in [
            item.lower()
            for item in conditions
        ]:

            conditions.append(value)

    return "; ".join(
        conditions
    )

def get_referenced_section(row):

    existing = normalize_text(
        row["related_section"]
    )

    if existing:
        return existing

    text = normalize_text(
        row["text"]
    )

    results = []

    matches = re.findall(
        r"\bSection\s+"
        r"(\d{2})\s*(\d{4})\b",
        text,
        flags=re.IGNORECASE
    )

    for division, number in matches:

        section = (
            division
            + " "
            + number
        )

        if section not in results:

            results.append(section)

    return "; ".join(results)

# PDF PAGE

def get_pdf_page(row):

    page = safe_text(
        row["pdf_page"]
    )

    if not page:
        return ""

    try:

        page_number = int(
            float(page)
        )

        return (
            "PDF Page "
            + str(page_number)
        )

    except ValueError:

        return (
            "PDF Page "
            + page
        )

def is_valid_requirement(
    requirement,
    source_text
):

    requirement = normalize_text(
        requirement
    )

    source_text = normalize_text(
        source_text
    )

    if not requirement:
        return False

    if any(
        phrase in source_text.upper()
        for phrase in [
            "THIS PAGE INTENTIONALLY LEFT BLANK",
            "TABLE OF CONTENTS",
            "SECTIONS NOT SUBMITTED FOR THIS PRINTING"
        ]
    ):

        return False

    if re.search(
        r"\bBID\s+SET\s+SECTION\s+"
        r"\d{2}\s*\d{4}"
        r"\s*-\s*PAGE\b",
        source_text,
        flags=re.IGNORECASE
    ):

        return False

    return True

# UNIQUE SPECIFICATION LEAF KEY
# Therefore, one specification leaf can appear only once.

def build_specification_leaf_key(row):

    values = [
        safe_text(
            row["project_name"]
        ),
        safe_text(
            row["specification_name"]
        ),
        safe_text(
            row["spec_section"]
        ),
        safe_text(
            row["part"]
        ),
        safe_text(
            row["subsection"]
        ),
        safe_text(
            row["level_a"]
        ),
        safe_text(
            row["level_1"]
        ),
        safe_text(
            row["level_2"]
        ),
        safe_text(
            row["level_3"]
        ),
        safe_text(
            row["exact_text"]
        ),
        safe_text(
            row["text"]
        ),
        safe_text(
            row["pdf_page"]
        )
    ]

    return " | ".join(
        normalize_for_comparison(
            value
        )
        for value in values
    )

def main():

    print("\n")
    print("=" * 72)

    print(
        "PRIORITY DRAWING-SCOPED SPECIFICATION EXTRACTION"
    )

    print("=" * 72)

    print(
        "\nMatching priority:"
    )

    print(
        "1. BID SET Section"
    )

    print(
        "2. Topic / Property, only when no BID match exists"
    )

    print(
        "\nOne specification leaf can appear only once."
    )

    print(
        "\n1. Reading drawing scope rows..."
    )

    scopes = load_drawing_scopes()

    print(
        "\n2. Reading extracted_blocks.csv..."
    )

    df = load_specification_extraction()

    requirements_df = df[
        (
            df["part"]
            .fillna("")
            .str.upper()
            .str.strip()
            .str.match(
                VALID_PART_PATTERN
            )
        )
        &
        (
            df["text"]
            .fillna("")
            .str.strip()
            != ""
        )
    ].copy()

    if requirements_df.empty:

        raise ValueError(
            "No Part 1, Part 2, or Part 3 "
            "text rows were found."
        )

    print(
        "Specification leaf rows:",
        len(requirements_df)
    )

    # Build matching context once.
    requirements_df[
        "_match_context"
    ] = requirements_df.apply(
        build_spec_match_context,
        axis=1
    )

    requirements_df[
        "_spec_leaf_key"
    ] = requirements_df.apply(
        build_specification_leaf_key,
        axis=1
    )

    # MATCH EACH SPECIFICATION ROW ONCE

    print(
        "\n3. Matching hierarchy to drawing scopes..."
    )

    selected_matches = []

    seen_specification_leaves = set()

    total_rows = len(
        requirements_df
    )

    for checked_count, (
        row_index,
        row
    ) in enumerate(
        requirements_df.iterrows(),
        start=1
    ):

        leaf_key = row[
            "_spec_leaf_key"
        ]

        # Prevent source duplicates before matching.
        if leaf_key in seen_specification_leaves:
            continue

        winning_scope = (
            find_winning_scope(
                row,
                scopes
            )
        )

        if winning_scope is None:
            continue

        seen_specification_leaves.add(
            leaf_key
        )

        selected_matches.append({

            "row_index":
                row_index,

            "drawing_topic":
                winning_scope[
                    "drawing_topic"
                ],

            "bid_set_section":
                winning_scope[
                    "bid_set_section"
                ],

            "match_source":
                winning_scope[
                    "match_source"
                ],

            "match_score":
                winning_scope[
                    "score"
                ],

            "match_reason":
                winning_scope[
                    "reason"
                ],

            "spec_leaf_key":
                leaf_key
        })

        if checked_count % 5000 == 0:

            print(
                "  Rows checked:",
                checked_count,
                "/",
                total_rows
            )

    if not selected_matches:

        raise ValueError(
            "No specification hierarchy rows matched "
            "the drawing scopes."
        )

    print(
        "Unique specification leaves matched:",
        len(selected_matches)
    )

    print(
        "\n4. Creating final requirement rows..."
    )

    results = []

    for match in selected_matches:

        row = requirements_df.loc[
            match["row_index"]
        ]

        source_text = get_source_text(
            row
        )

        if not source_text:
            continue

        requirement = get_requirement(
            row
        )

        if not is_valid_requirement(
            requirement,
            source_text
        ):

            continue

        property_name = detect_property(
            row,
            requirement
        )

        category = detect_category(
            row,
            property_name,
            requirement
        )

        conditions = extract_conditions(
            row
        )

        results.append({

            "Drawing Topic / Property":
                match[
                    "drawing_topic"
                ],

            "BID SET Section":
                match[
                    "bid_set_section"
                ],

            "Match Source":
                match[
                    "match_source"
                ],

            "Category":
                category,

            "Project Name":
                safe_text(
                    row["project_name"]
                ),

            "Specification Name":
                safe_text(
                    row[
                        "specification_name"
                    ]
                ),

            "Specification Date":
                safe_text(
                    row[
                        "specification_date"
                    ]
                ),

            "Section":
                safe_text(
                    row["spec_section"]
                ),

            "Part":
                safe_text(
                    row["part"]
                ),

            "Subsection":
                safe_text(
                    row["subsection"]
                ),

            "Level A":
                safe_text(
                    row["level_a"]
                ),

            "Level 1":
                safe_text(
                    row["level_1"]
                ),

            "Level 2":
                safe_text(
                    row["level_2"]
                ),

            "Level 3":
                safe_text(
                    row["level_3"]
                ),

            "Topic / Property":
                property_name,

            "Requirement":
                requirement,

            "Conditions":
                conditions,

            "Source Text":
                source_text,

            "PDF Page":
                get_pdf_page(
                    row
                ),

            "Referenced Section":
                get_referenced_section(
                    row
                ),

            "_match_score":
                match[
                    "match_score"
                ],

            "_spec_leaf_key":
                match[
                    "spec_leaf_key"
                ]
        })

    output_df = pd.DataFrame(
        results
    )

    if output_df.empty:

        raise ValueError(
            "No valid requirement rows remained."
        )

    rows_before_final_deduplication = len(
        output_df
    )

    # FINAL DEDUPLICATION

    output_df = (
        output_df
        .sort_values(
            by=[
                "_match_score"
            ],
            ascending=False
        )
        .drop_duplicates(
            subset=[
                "_spec_leaf_key"
            ],
            keep="first"
        )
        .reset_index(drop=True)
    )

    # ASSIGN FINAL IDS

    output_df.insert(
        0,
        "ID",
        [
            f"AUTO-{number:05d}"
            for number in range(
                1,
                len(output_df) + 1
            )
        ]
    )

    output_df = output_df.drop(
        columns=[
            "_match_score",
            "_spec_leaf_key"
        ]
    )

    output_df = output_df[
        OUTPUT_COLUMNS
    ]

    output_df.to_csv(
        OUTPUT_FILE,
        index=False,
        encoding="utf-8-sig"
    )

    print("\n")
    print("=" * 72)

    print(
        "FINAL TEXT EXTRACTION COMPLETE"
    )

    print("=" * 72)

    print(
        "Drawing scope pairs:",
        len(scopes)
    )

    print(
        "Specification leaf rows checked:",
        len(requirements_df)
    )

    print(
        "Rows before final deduplication:",
        rows_before_final_deduplication
    )

    print(
        "Final unique specification rows:",
        len(output_df)
    )

    print(
        "\nMatches by priority source:\n"
    )

    print(
        output_df[
            "Match Source"
        ]
        .value_counts()
    )

    print(
        "\nOutput file:"
    )

    print(
        OUTPUT_FILE
    )

    print(
        "\nFirst 30 rows:\n"
    )

    print(
        output_df[
            [
                "ID",
                "Drawing Topic / Property",
                "BID SET Section",
                "Match Source",
                "Specification Name",
                "Section",
                "Subsection",
                "Topic / Property",
                "Requirement",
                "Conditions",
                "PDF Page"
            ]
        ]
        .head(30)
        .to_string(
            index=False
        )
    )

    print("\n")
    print("=" * 72)


if __name__ == "__main__":

    main()