export const SOURCES = {
  matches: {
    file: "potential_requirement_matches_v2.csv",
    label: "Potential requirement matches",
    mappings: {
      "Drawing ID": { aliases: ["Drawing ID", "Drawing_ID", "Drawing Finding ID", "Finding ID"], required: true },
      "Specification ID": { aliases: ["Specification ID", "Specification_ID", "Spec ID", "Requirement ID", "AUTO ID", "Specification AUTO ID"], required: true },
      "Drawing Material": { aliases: ["Drawing Material", "Drawing_Material", "Drawing Product / Material"] },
      "Specification Material": { aliases: ["Specification Material", "Specification_Material", "Spec Material", "Specification Product / Material"] },
      "Drawing Requirement": { aliases: ["Drawing Requirement", "Drawing_Requirement", "Original Drawing Requirement", "Drawing Text"], required: true },
      "Specification Requirement": { aliases: ["Specification Requirement", "Specification_Requirement", "Spec Requirement", "Original Specification Requirement", "Specification Text"], required: true },
      "Drawing Evidence": { aliases: ["Drawing Evidence", "Drawing_Evidence", "Original Drawing Evidence"] },
      "Specification Evidence": { aliases: ["Specification Evidence", "Specification_Evidence", "Spec Evidence", "Original Specification Evidence"] },
      "Drawing Location": { aliases: ["Drawing Location", "Drawing_Location", "Drawing Page"] },
      "Specification Location": { aliases: ["Specification Location", "Specification_Location", "Spec Location", "Specification Page", "Spec Page"] },
      Similarity: { aliases: ["Similarity", "Similarity Score", "Score", "Model Similarity"], required: true },
      "Review Status": { aliases: ["Review Status", "Review_Status", "Status"] },
    },
    keyFields: ["Drawing ID", "Specification ID"],
  },
  glossary: {
    file: "abbreviations (5).csv",
    label: "Abbreviation glossary",
    mappings: {
      pdf_page_index: { aliases: ["pdf_page_index", "PDF Page Index", "page index", "page"] },
      abbrev: { aliases: ["abbrev", "abbreviation", "abbreviation text"], required: true },
      expansion: { aliases: ["expansion", "definition", "full expansion"], required: true },
      entity_type: { aliases: ["entity_type", "entity type", "type"] },
      candidate: { aliases: ["candidate", "is candidate"] },
    },
    keyFields: ["pdf_page_index", "abbrev"],
  },
  specifications: {
    file: "automatic_requirements.csv",
    label: "Specification requirements",
    mappings: {
      ID: { aliases: ["ID", "Specification ID", "Requirement ID", "AUTO ID"], required: true },
      Field: { aliases: ["Field", "Category", "Requirement Category"] },
      "Project Name": { aliases: ["Project Name", "Project"] },
      "Specification Name": { aliases: ["Specification Name", "Spec Name"] },
      "Specification Date": { aliases: ["Specification Date", "Spec Date"] },
      Section: { aliases: ["Section", "Specification Section", "Section Number"] },
      Part: { aliases: ["Part", "Specification Part"] },
      Subsection: { aliases: ["Subsection", "Specification Subsection"] },
      "Level A": { aliases: ["Level A"] },
      "Level 1": { aliases: ["Level 1"] },
      "Level 2": { aliases: ["Level 2"] },
      "Level 3": { aliases: ["Level 3"] },
      "Product / Material": { aliases: ["Product / Material", "Product", "Material"] },
      Property: { aliases: ["Property", "Topic / Property", "Topic", "Topic_Property"] },
      Requirement: { aliases: ["Requirement", "Specification Requirement", "Requirement Text"], required: true },
      Conditions: { aliases: ["Conditions", "Condition"] },
      "Exact Text": { aliases: ["Exact Text", "Source Text", "Evidence", "Original Text"], required: true },
      Location: { aliases: ["Location", "PDF Page", "Page", "PDF Page Number"], required: true },
      "Related Section": { aliases: ["Related Section", "Referenced Section"] },
    },
    keyFields: ["ID"],
  },
};

export const OPTIONAL_SOURCES = {
  findings: {
    file: "drawing_findings.csv",
    mappings: {
      ID: { aliases: ["ID"], required: true },
      Field: { aliases: ["Field"] },
      "Project Name": { aliases: ["Project Name"] },
      "Product / Material": { aliases: ["Product / Material"] },
      Property: { aliases: ["Property"] },
      Requirement: { aliases: ["Requirement"] },
      Conditions: { aliases: ["Conditions"] },
      "Exact Text": { aliases: ["Exact Text"] },
      Location: { aliases: ["Location"] },
    },
    keyFields: ["ID"],
  },
  textBlocks: {
    file: "drawing_textual evidence.csv",
    mappings: Object.fromEntries(
      ["pdf_page_index", "block_id", "text", "x0", "y0", "x1", "y1", "page_width", "page_height", "block_type", "source_file"]
        .map((field) => [field, { aliases: [field] }]),
    ),
    keyFields: ["pdf_page_index", "block_id"],
  },
  extractedBlocks: {
    file: "extraction-runs/2026-11-10-run-01/extracted_blocks.csv",
  },
};
