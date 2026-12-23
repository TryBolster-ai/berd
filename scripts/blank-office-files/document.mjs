import { FONT, save, theme } from "./parts.mjs";

/* A document: styles people expect, on A4 or Letter by their printer. */

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
/** @param place in the list that people choose from, the smallest first. The numbers are
      Word's, except that "No spacing" does not stand between Normal and the headings. */
const style = (
  id,
  name,
  {
    size,
    bold,
    color,
    before = 0,
    after = 0,
    level,
    next = "Normal",
    extra = "",
    place,
  },
) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${next}"/><w:uiPriority w:val="${place}"/><w:qFormat/><w:pPr>${level === undefined ? "" : "<w:keepNext/><w:keepLines/>"}<w:spacing w:before="${before}" w:after="${after}"/>${extra}${level === undefined ? "" : `<w:outlineLvl w:val="${level}"/>`}</w:pPr><w:rPr>${bold ? "<w:b/>" : ""}${color ? `<w:color w:val="${color}"/>` : ""}${size ? `<w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/>` : ""}</w:rPr></w:style>`;
const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:uiPriority w:val="0"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${[
  style("Title", "Title", { size: 26, bold: true, after: 60, place: 10 }),
  style("Subtitle", "Subtitle", {
    size: 14,
    color: "6B655E",
    after: 240,
    place: 11,
  }),
  // The editor would add 7 to 9 by itself, in looks of its own and in front of the others.
  ...[20, 16, 13, 12, 11, 11, 11, 11, 11].map((size, i) =>
    style(`Heading${i + 1}`, `heading ${i + 1}`, {
      size,
      bold: true,
      color: i > 3 ? "6B655E" : undefined,
      before: [360, 300, 240][i] ?? 200,
      after: 80,
      level: i,
      place: 9,
    }),
  ),
  style("Quote", "Quote", {
    color: "44403B",
    before: 120,
    after: 120,
    next: "Quote",
    place: 29,
    extra: '<w:ind w:left="480" w:right="480"/>',
  }),
  // The space below only counts for the last point: between two of them there is none.
  style("ListParagraph", "List Paragraph", {
    after: 120,
    next: "ListParagraph",
    place: 34,
    extra: '<w:ind w:left="720"/><w:contextualSpacing/>',
  }),
  style("NoSpacing", "No Spacing", { next: "NoSpacing", place: 36 }),
].join(
  "",
)}<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="084BFF"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFB8AF"/>`).join("")}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
save(
  "docx",
  "word/document.xml",
  {
    "word/document.xml": [
      "wordprocessingml.document.main",
      `<w:document ${W}><w:body><w:p/><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    ],
    "word/styles.xml": ["wordprocessingml.styles", styles],
    "word/theme/theme1.xml": ["theme", theme],
  },
  {
    "word/document.xml": [
      ["styles", "styles.xml"],
      ["theme", "theme/theme1.xml"],
    ],
  },
);
