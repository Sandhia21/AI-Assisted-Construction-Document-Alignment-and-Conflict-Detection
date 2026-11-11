import pandas as pd
import re


# ============================================================
# FILE SETTINGS
# ============================================================

INPUT_FILE = "extracted_blocks.csv"
OUTPUT_FILE = "automatic_requirements.csv"


# ============================================================
# READ HIERARCHICAL EXTRACTION
# ============================================================

df = pd.read_csv(INPUT_FILE)


required_columns = [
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


missing_columns = [
    column
    for column in required_columns
    if column not in df.columns
]


if missing_columns:
    raise ValueError(
        "Missing required columns:\n"
        + ", ".join(missing_columns)
    )


df = df.sort_values(
    by=[
        "pdf_page",
        "block_id",
        "row_id"
    ]
).reset_index(drop=True)


# ============================================================
# BASIC TEXT HELPERS
# ============================================================

def safe_text(value):

    if pd.isna(value):
        return ""

    return str(value).strip()


def normalize_text(value):

    text = safe_text(value)

    if not text:
        return ""

    text = text.replace("‚Äì", "–")
    text = text.replace("‚Äî", "—")
    text = text.replace("\u00a0", " ")

    # Fix broken R-values
    text = re.sub(
        r"R-\s*(\d+)",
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

    # Fix PDF hyphenation such as:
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


# ============================================================
# SELECT PART 1, PART 2, AND PART 3
# ============================================================

requirements_df = df[
    df["part"]
    .fillna("")
    .str.upper()
    .str.strip()
    .str.match(
        r"^PART\s+(?:1|2|3|I|II|III)\b"
    )
].copy()


requirements_df = requirements_df[
    requirements_df["text"]
    .fillna("")
    .str.strip()
    != ""
].copy()


if requirements_df.empty:
    raise ValueError(
        "No Part 1, Part 2, or Part 3 "
        "leaf rows were found."
    )


print(
    "Hierarchical leaf rows selected:",
    len(requirements_df)
)


# ============================================================
# REMOVE CLAUSE MARKER
#
# Examples:
#
# A. Use of Site
# -> Use of Site
#
# 1. Locations
# -> Locations
#
# a. DuPont
# -> DuPont
# ============================================================

def remove_marker(value):

    value = normalize_text(value)

    return re.sub(
        r"^(?:"
        r"[A-Z]\."
        r"|[a-z]\."
        r"|\d+\."
        r"|\d+\)"
        r"|[a-z]\)"
        r")\s*",
        "",
        value
    ).strip()


# ============================================================
# SPLIT SIDE HEADING AND CONTENT
#
# Example:
#
# Owner-Initiated Proposal Requests:
# Architect will issue...
#
# becomes:
#
# label = Owner-Initiated Proposal Requests
# value = Architect will issue...
# ============================================================

def split_label_value(value):

    cleaned = remove_marker(value)

    if ":" not in cleaned:
        return "", cleaned

    label, body = cleaned.split(
        ":",
        1
    )

    return (
        label.strip(),
        body.strip()
    )


# ============================================================
# NORMALIZE TOPIC / PROPERTY
# ============================================================

def normalize_property(value):

    value = normalize_text(value)

    # Type and Compressive Resistance
    # -> Compressive Resistance
    value = re.sub(
        r"^Type and\s+",
        "",
        value,
        flags=re.IGNORECASE
    )

    mapping = {

        "FLAME SPREAD INDEX (FSI)":
            "Flame Spread Index",

        "SMOKE DEVELOPED INDEX (SDI)":
            "Smoke Developed Index",

        "THERMAL RESISTANCE, R-VALUE":
            "Thermal Resistance",

        "COMPRESSIVE RESISTANCE":
            "Compressive Resistance",

        "COMPRESSIVE STRENGTH":
            "Compressive Strength",

        "WATER ABSORPTION":
            "Water Absorption",

        "WATER VAPOR PERMEANCE":
            "Water Vapor Permeance",

        "THERMAL CONDUCTIVITY (K-FACTOR)":
            "Thermal Conductivity",

        "MAXIMUM DENSITY":
            "Density",

        "VOLATILE ORGANIC CONTENT (VOC)":
            "Volatile Organic Content",

        "LOCATIONS":
            "Locations",

        "BOARD SIZE":
            "Board Size",

        "BOARD THICKNESS":
            "Board Thickness",

        "APPLICATION TEMPERATURE":
            "Application Temperature",

        "TEMPERATURE RESISTANCE":
            "Temperature Resistance",

        "SUBSTITUTIONS":
            "Substitutions",

        "APPLICATION":
            "Application",

        "WIDTH":
            "Width",

        "FACING":
            "Facing",

        "BOARD EDGES":
            "Board Edges"
    }

    return mapping.get(
        value.upper(),
        value
    )


# ============================================================
# HIERARCHY HELPERS
# ============================================================

def get_parent_values(row):

    return [
        safe_text(row["level_a"]),
        safe_text(row["level_1"]),
        safe_text(row["level_2"]),
        safe_text(row["level_3"])
    ]


# ============================================================
# SHORT TOPIC / PROPERTY CHECK
#
# Topic / Property should look like:
#
# Use of Site
# Documentation
# Quotation Form
# Thermal Resistance
# Owner-Initiated Proposal Requests
#
# It should NOT be an entire requirement sentence.
# ============================================================

def is_short_property_heading(value):

    value = normalize_text(value)

    if not value:
        return False

    words = value.split()

    # Long phrases are probably requirement content.
    if len(words) > 10:
        return False

    # Complete sentences are usually requirements.
    if value.endswith(
        (
            ".",
            ";"
        )
    ):
        return False

    lower = value.lower()

    # Action-oriented phrases should not become Topic/Property.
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
        "see ",
        "architect will ",
        "architect may ",
        "contractor will ",
        "contractor shall ",
        "contractor may "
    ]

    if any(
        lower.startswith(starter)
        for starter in action_starters
    ):
        return False

    return True


# ============================================================
# TOPIC / PROPERTY DETECTION
#
# RULE:
#
# 1. Short heading before ":" in final leaf
# 2. Known technical property
# 3. Short parent heading
# 4. Otherwise -> Requirement
# ============================================================

def detect_property(row):

    leaf = normalize_text(
        row["text"]
    )

    leaf_clean = remove_marker(
        leaf
    )


    # ========================================================
    # 1. FINAL LEAF HAS SIDE HEADING
    #
    # Example:
    #
    # Use of Site: Limit use...
    #
    # Topic / Property:
    # Use of Site
    # ========================================================

    if ":" in leaf_clean:

        property_name = (
            leaf_clean
            .split(
                ":",
                1
            )[0]
            .strip()
        )

        property_name = normalize_property(
            property_name
        )

        if is_short_property_heading(
            property_name
        ):
            return property_name


    # ========================================================
    # 2. WELL-KNOWN TECHNICAL PROPERTIES
    # ========================================================

    technical_patterns = [

        (
            r"\bCompressive Resistance\b",
            "Compressive Resistance"
        ),

        (
            r"\bCompressive Strength\b",
            "Compressive Strength"
        ),

        (
            r"\bThermal Resistance\b|\bR-value\b",
            "Thermal Resistance"
        ),

        (
            r"\bFlame Spread Index\b",
            "Flame Spread Index"
        ),

        (
            r"\bSmoke Developed Index\b",
            "Smoke Developed Index"
        ),

        (
            r"\bWater Absorption\b",
            "Water Absorption"
        ),

        (
            r"\bWater Vapor Permeance\b",
            "Water Vapor Permeance"
        ),

        (
            r"\bThermal Conductivity\b",
            "Thermal Conductivity"
        ),

        (
            r"\bThermal Resistivity\b",
            "Thermal Resistivity"
        ),

        (
            r"\bApplication Temperature\b",
            "Application Temperature"
        ),

        (
            r"\bTemperature Resistance\b",
            "Temperature Resistance"
        ),

        (
            r"\bVolatile Organic Content\b|\bVOC\b",
            "Volatile Organic Content"
        ),

        (
            r"\bBoard Thickness\b",
            "Board Thickness"
        ),

        (
            r"\bBoard Size\b",
            "Board Size"
        ),

        (
            r"\bDensity\b",
            "Density"
        )
    ]


    for pattern, property_name in technical_patterns:

        if re.search(
            pattern,
            leaf_clean,
            flags=re.IGNORECASE
        ):
            return property_name


    # ========================================================
    # 3. CHECK PARENT LEVELS
    #
    # Deepest parent first.
    # ========================================================

    parent_levels = [

        safe_text(row["level_3"]),
        safe_text(row["level_2"]),
        safe_text(row["level_1"]),
        safe_text(row["level_a"])
    ]


    for parent in parent_levels:

        if not parent:
            continue

        parent_clean = remove_marker(
            parent
        )


        # ----------------------------------------------------
        # Parent has "Heading: content"
        #
        # Keep only Heading.
        # ----------------------------------------------------

        if ":" in parent_clean:

            property_name = (
                parent_clean
                .split(
                    ":",
                    1
                )[0]
                .strip()
            )

            property_name = normalize_property(
                property_name
            )

            if is_short_property_heading(
                property_name
            ):
                return property_name


        # ----------------------------------------------------
        # Parent is already a short side heading.
        # ----------------------------------------------------

        parent_property = normalize_property(
            parent_clean
        )

        if is_short_property_heading(
            parent_property
        ):
            return parent_property


    # ========================================================
    # 4. LEAF ITSELF IS A SHORT HEADING
    # ========================================================

    if is_short_property_heading(
        leaf_clean
    ):
        return normalize_property(
            leaf_clean
        )


    # ========================================================
    # 5. NOTHING RELIABLE
    # ========================================================

    return "Requirement"


# ============================================================
# REQUIREMENT
#
# Final leaf becomes the Requirement.
#
# If it is:
#
# Documentation: Maintain detailed records...
#
# Requirement becomes:
#
# Maintain detailed records...
# ============================================================

def get_requirement(row):

    leaf = normalize_text(
        row["text"]
    )

    label, value = split_label_value(
        leaf
    )

    if label and value:
        return value

    return leaf


# ============================================================
# STANDARD EXTRACTION
# ============================================================

def extract_standards(text):

    standards = []

    patterns = [

        r"\bASTM\s+"
        r"[A-Z]\d+[A-Z]?"
        r"(?:/[A-Z]\d+[A-Z]?)?\b",

        r"\bNFPA\s+\d+\b",

        r"\bANSI\s+"
        r"[A-Z]?\d+"
        r"(?:\.\d+)?\b"
    ]


    for pattern in patterns:

        matches = re.findall(
            pattern,
            text,
            flags=re.IGNORECASE
        )

        for match in matches:

            value = (
                normalize_text(match)
                .upper()
            )

            if value not in standards:
                standards.append(value)

    return standards


# ============================================================
# CONDITIONS
#
# IMPORTANT:
#
# Conditions primarily come from the FINAL LEAF.
#
# Only short classification-like parents are inherited.
# This avoids false conditions from long parent paragraphs.
# ============================================================

def extract_conditions(row):

    leaf = normalize_text(
        row["text"]
    )

    conditions = []


    # ========================================================
    # BUILD CONDITION SOURCE
    #
    # Always include leaf.
    #
    # Only include short parent classifications such as:
    #
    # Type I
    # Class 1
    # Grade 1
    #
    # Not long parent paragraphs.
    # ========================================================

    condition_parts = [
        leaf
    ]


    parents = get_parent_values(
        row
    )


    for parent in parents:

        if not parent:
            continue

        parent_clean = remove_marker(
            parent
        )

        # Only inherit relatively short parent context.
        if len(
            parent_clean.split()
        ) <= 8:

            if re.search(
                r"\b("
                r"Type|Class|Classes|Grade|Grades"
                r")\b",
                parent_clean,
                flags=re.IGNORECASE
            ):

                condition_parts.append(
                    parent_clean
                )


    source = normalize_text(
        " ".join(
            condition_parts
        )
    )


    # --------------------------------------------------------
    # REFERENCE STANDARDS
    # --------------------------------------------------------

    standards = extract_standards(
        source
    )


    if standards:

        conditions.append(
            "Test/reference: "
            + "; ".join(
                standards
            )
        )


    # --------------------------------------------------------
    # LIMITS
    # --------------------------------------------------------

    limit_patterns = [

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
            r"(?<!not )\bless than\b",
            "less than"
        ),

        (
            r"\bnominal\b",
            "nominal"
        )
    ]


    for pattern, condition in limit_patterns:

        if re.search(
            pattern,
            source,
            flags=re.IGNORECASE
        ):

            if condition not in conditions:
                conditions.append(
                    condition
                )


    # --------------------------------------------------------
    # TYPE
    # --------------------------------------------------------

    type_matches = re.findall(

        r"\bType\s+"
        r"(?:"
        r"I{1,3}|IV|V|VI|VII|VIII|IX|"
        r"X|XI|XII"
        r")\b",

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


    # --------------------------------------------------------
    # CLASS
    # --------------------------------------------------------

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


    # --------------------------------------------------------
    # GRADE
    # --------------------------------------------------------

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


    # --------------------------------------------------------
    # THICKNESS
    # --------------------------------------------------------

    thickness_patterns = [

        r"\bper\s+"
        r"\d+(?:\.\d+)?"
        r"\s+inch thickness\b",

        r"\bat\s+"
        r"\d+(?:-\d+/\d+|\s+\d+/\d+|\.\d+)?"
        r"\s+inch(?:es)?\s+thick\b",

        r"\bat\s+"
        r"\d+(?:\.\d+)?"
        r"\s+inch thickness\b"
    ]


    for pattern in thickness_patterns:

        matches = re.findall(
            pattern,
            source,
            flags=re.IGNORECASE
        )

        for match in matches:

            value = normalize_text(
                match
            )

            if value.lower() not in [
                item.lower()
                for item in conditions
            ]:
                conditions.append(value)


    # --------------------------------------------------------
    # TEMPERATURE
    # --------------------------------------------------------

    temperature_matches = re.findall(

        r"\bat\s+"
        r"(?:minus\s+)?"
        r"\d+(?:\.\d+)?"
        r"\s+degrees F"
        r"(?:\s+mean temperature)?",

        source,

        flags=re.IGNORECASE
    )


    for match in temperature_matches:

        value = normalize_text(
            match
        )

        if value.lower() not in [
            item.lower()
            for item in conditions
        ]:
            conditions.append(value)


    # --------------------------------------------------------
    # OTHER CONDITIONS
    # --------------------------------------------------------

    other_conditions = [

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
        ),

        (
            r"\bat contact surfaces\b",
            "at contact surfaces"
        ),

        (
            r"\bwithout gaps or voids\b",
            "without gaps or voids"
        ),

        (
            r"\bdo not compress\b",
            "do not compress"
        ),

        (
            r"\bsubject to compliance\b",
            "subject to compliance"
        )
    ]


    for pattern, value in other_conditions:

        if re.search(
            pattern,
            source,
            flags=re.IGNORECASE
        ):

            if value.lower() not in [
                item.lower()
                for item in conditions
            ]:
                conditions.append(value)


    return "; ".join(
        conditions
    )


# ============================================================
# CATEGORY
# ============================================================

def detect_category(
    row,
    property_name
):

    part = safe_text(
        row["part"]
    ).upper()


    hierarchy = " ".join(
        get_parent_values(
            row
        )
    ).lower()


    leaf = safe_text(
        row["text"]
    ).lower()


    # --------------------------------------------------------
    # MANUFACTURER / PRODUCT
    #
    # Use explicit hierarchy headings, not any occurrence
    # of the word "product".
    # --------------------------------------------------------

    manufacturer_headings = [
        "manufacturers",
        "products",
        "available products",
        "basis of design",
        "approved products",
        "anchor adhesives"
    ]


    if any(
        heading in hierarchy
        for heading in manufacturer_headings
    ):

        return "Manufacturer/Product"


    # --------------------------------------------------------
    # PERFORMANCE
    # --------------------------------------------------------

    performance_properties = {

        "Compressive Resistance",
        "Compressive Strength",
        "Thermal Resistance",
        "Flame Spread Index",
        "Smoke Developed Index",
        "Water Absorption",
        "Water Vapor Permeance",
        "Thermal Conductivity",
        "Thermal Resistivity",
        "Density",
        "Application Temperature",
        "Temperature Resistance",
        "Volatile Organic Content"
    }


    if property_name in performance_properties:

        return "Performance"


    # --------------------------------------------------------
    # DIMENSION
    # --------------------------------------------------------

    if any(
        term in property_name.lower()
        for term in [
            "thickness",
            "width",
            "height",
            "diameter",
            "size",
            "plate",
            "spindle"
        ]
    ):

        return "Dimension"


    # --------------------------------------------------------
    # REFERENCES
    # --------------------------------------------------------

    requirement = get_requirement(
        row
    ).lower()


    if (
        requirement.startswith(
            "section "
        )
        or requirement.startswith(
            "see section "
        )
        or "reference standards"
        in hierarchy
    ):

        return "Reference"


    # --------------------------------------------------------
    # SUBMITTAL
    # --------------------------------------------------------

    if any(
        term in hierarchy
        for term in [
            "submittals",
            "product data",
            "test report",
            "certificate",
            "installation instructions"
        ]
    ):

        return "Submittal"


    # --------------------------------------------------------
    # PART 3
    # --------------------------------------------------------

    if part.startswith(
        "PART 3"
    ):

        if any(
            term in (
                hierarchy + " " + leaf
            )
            for term in [
                "protect",
                "protection",
                "damage",
                "damaged"
            ]
        ):

            return "Protection"

        return "Installation"


    # --------------------------------------------------------
    # PART 1
    # --------------------------------------------------------

    if part.startswith(
        "PART 1"
    ):

        return "General"


    # --------------------------------------------------------
    # APPLICATION
    # --------------------------------------------------------

    if any(
        term in property_name.lower()
        for term in [
            "location",
            "application"
        ]
    ):

        return "Application"


    return "Material"


# ============================================================
# SOURCE TEXT
# ============================================================

def get_source_text(row):

    exact_text = safe_text(
        row["exact_text"]
    )

    if exact_text:
        return exact_text

    return safe_text(
        row["text"]
    )


# ============================================================
# REFERENCED SECTION
# ============================================================

def get_referenced_section(row):

    existing = safe_text(
        row["related_section"]
    )

    if existing:
        return existing


    leaf = safe_text(
        row["text"]
    )


    matches = re.findall(
        r"\bSection\s+"
        r"(\d{2})\s*(\d{4})\b",
        leaf,
        flags=re.IGNORECASE
    )


    sections = []


    for division, number in matches:

        section = (
            division
            + " "
            + number
        )

        if section not in sections:
            sections.append(section)


    return "; ".join(
        sections
    )


# ============================================================
# PDF PAGE
# ============================================================

def get_pdf_page(row):

    page = safe_text(
        row["pdf_page"]
    )

    if page:
        return "PDF Page " + page

    return ""


# ============================================================
# PROCESS REQUIREMENTS
# ============================================================

results = []

counter = 1


for _, row in requirements_df.iterrows():

    requirement = get_requirement(
        row
    )


    if not requirement:
        continue


    property_name = detect_property(
        row
    )


    category = detect_category(
        row,
        property_name
    )


    conditions = extract_conditions(
        row
    )


    results.append({

        "ID":
            f"AUTO-{counter:05d}",

        "Category":
            category,

        "Project Name":
            safe_text(
                row["project_name"]
            ),

        "Specification Name":
            safe_text(
                row["specification_name"]
            ),

        "Specification Date":
            safe_text(
                row["specification_date"]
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
            get_source_text(
                row
            ),

        "PDF Page":
            get_pdf_page(
                row
            ),

        "Referenced Section":
            get_referenced_section(
                row
            )
    })


    counter += 1


# ============================================================
# FINAL COLUMN ORDER
# ============================================================

columns = [

    "ID",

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


output_df = pd.DataFrame(
    results,
    columns=columns
)


# ============================================================
# REMOVE DUPLICATES
# ============================================================

if not output_df.empty:

    output_df = (

        output_df

        .drop_duplicates(

            subset=[

                "Project Name",

                "Specification Name",

                "Section",

                "Part",

                "Subsection",

                "Level A",

                "Level 1",

                "Level 2",

                "Level 3",

                "Requirement",

                "PDF Page"
            ]
        )

        .reset_index(
            drop=True
        )
    )


    # Re-number IDs after duplicate removal.

    output_df["ID"] = [

        f"AUTO-{number:05d}"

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
    "FINAL AUTOMATIC REQUIREMENT EXTRACTION COMPLETE"
)

print("=" * 72)


print(
    f"Input file: "
    f"{INPUT_FILE}"
)


print(
    f"Leaf rows processed: "
    f"{len(requirements_df)}"
)


print(
    f"Requirements created: "
    f"{len(output_df)}"
)


print(
    f"Output file: "
    f"{OUTPUT_FILE}"
)


if not output_df.empty:

    print(
        "\nRequirements by Part:\n"
    )

    print(
        output_df[
            "Part"
        ]
        .value_counts()
    )


    print(
        "\nRequirements by Category:\n"
    )

    print(
        output_df[
            "Category"
        ]
        .value_counts()
    )


    print(
        "\nFirst 40 extracted requirements:\n"
    )


    preview_columns = [

        "ID",

        "Category",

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

        "PDF Page"
    ]


    print(

        output_df[
            preview_columns
        ]

        .head(40)

        .to_string(
            index=False
        )
    )


print("\n")
print("=" * 72)