import fs from "node:fs";
import { strToU8, zipSync } from "fflate";

/* What a new document, spreadsheet and deck start from: server/files/blank. Made here
   and not in an office program, so that they hold nobody's name, licence or fonts, and
   so that a change to them can be read.

   Everything is in Arial, which Word, Excel, PowerPoint, Google and HQ's editors all
   have or have the same size of, so a page breaks in the same place everywhere.

   Run it after changing it: `node scripts/blank-office-files.mjs`. */

const FONT = "Arial";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
const TYPE = "application/vnd.openxmlformats-officedocument";

const relations = (list) =>
  `<Relationships xmlns="${PACKAGE}/relationships">${list
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${OFFICE}/relationships/${type}" Target="${target}"/>`,
    )
    .join("")}</Relationships>`;

/** @param parts `{ path: [content type, xml] }` */
function save(name, main, parts, relationsOf = {}) {
  const files = {
    "[Content_Types].xml": `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(
      parts,
    )
      .map(
        ([path, [type]]) =>
          `<Override PartName="/${path}" ContentType="${TYPE}.${type}+xml"/>`,
      )
      .join("")}</Types>`,
    "_rels/.rels": relations([["officeDocument", main]]),
    ...Object.fromEntries(
      Object.entries(parts).map(([path, [, xml]]) => [path, xml]),
    ),
    ...Object.fromEntries(
      Object.entries(relationsOf).map(([path, list]) => [
        path.replace(/([^/]+)$/, "_rels/$1.rels"),
        relations(list),
      ]),
    ),
  };
  const zip = zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, xml]) => [path, strToU8(HEAD + xml)]),
    ),
    // The same bytes every time.
    { level: 9, mtime: new Date(1980, 0, 2) },
  );
  fs.writeFileSync(
    new URL(`../server/files/blank/new.${name}`, import.meta.url),
    zip,
  );
}

const COLORS = {
  dk1: "1E1C1A",
  lt1: "FFFFFF",
  dk2: "44403B",
  lt2: "F6F4F1",
  accent1: "084BFF",
  accent2: "0C8A4D",
  accent3: "E8590C",
  accent4: "7C3AED",
  accent5: "0E7490",
  accent6: "D6336C",
  hlink: "084BFF",
  folHlink: "7C3AED",
};
const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const line = (width) =>
  `<a:ln w="${width}">${fill}<a:prstDash val="solid"/></a:ln>`;
const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
const font = `<a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/>`;
const theme = `<a:theme xmlns:a="${DRAWING}" name="HQ"><a:themeElements><a:clrScheme name="HQ">${Object.entries(
  COLORS,
)
  .map(([name, rgb]) => `<a:${name}><a:srgbClr val="${rgb}"/></a:${name}>`)
  .join(
    "",
  )}</a:clrScheme><a:fontScheme name="HQ"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="HQ"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

/* ---------- A document: styles people expect, on A4 or Letter by their printer ---------- */

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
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
  },
) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${next}"/><w:qFormat/><w:pPr>${level === undefined ? "" : "<w:keepNext/><w:keepLines/>"}<w:spacing w:before="${before}" w:after="${after}"/>${extra}${level === undefined ? "" : `<w:outlineLvl w:val="${level}"/>`}</w:pPr><w:rPr>${bold ? "<w:b/>" : ""}${color ? `<w:color w:val="${color}"/>` : ""}${size ? `<w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/>` : ""}</w:rPr></w:style>`;
const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${[
  style("Title", "Title", { size: 26, bold: true, after: 60 }),
  style("Subtitle", "Subtitle", { size: 14, color: "6B655E", after: 240 }),
  ...[20, 16, 13, 12, 11, 11].map((size, i) =>
    style(`Heading${i + 1}`, `heading ${i + 1}`, {
      size,
      bold: true,
      color: i > 3 ? "6B655E" : undefined,
      before: [360, 300, 240, 200, 200, 200][i],
      after: 80,
      level: i,
    }),
  ),
  style("Quote", "Quote", {
    color: "44403B",
    before: 120,
    after: 120,
    next: "Quote",
    extra: '<w:ind w:left="480" w:right="480"/>',
  }),
  style("ListParagraph", "List Paragraph", {
    after: 40,
    next: "ListParagraph",
    extra: '<w:ind w:left="720"/><w:contextualSpacing/>',
  }),
].join(
  "",
)}<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="084BFF"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFB8AF"/>`).join("")}</w:tblBorders></w:tblPr></w:style></w:styles>`;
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

/* ---------- A spreadsheet with one empty sheet ---------- */

const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
save(
  "xlsx",
  "xl/workbook.xml",
  {
    "xl/workbook.xml": [
      "spreadsheetml.sheet.main",
      `<workbook ${S} xmlns:r="${OFFICE}/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    "xl/worksheets/sheet1.xml": [
      "spreadsheetml.worksheet",
      `<worksheet ${S}><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultColWidth="13" defaultRowHeight="15"/><sheetData/></worksheet>`,
    ],
    "xl/styles.xml": [
      "spreadsheetml.styles",
      `<styleSheet ${S}><fonts count="1"><font><sz val="10"/><color theme="1"/><name val="${FONT}"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ],
    "xl/theme/theme1.xml": ["theme", theme],
  },
  {
    "xl/workbook.xml": [
      ["worksheet", "worksheets/sheet1.xml"],
      ["styles", "styles.xml"],
      ["theme", "theme/theme1.xml"],
    ],
  },
);

/* ---------- A deck: widescreen, with the layouts one uses ---------- */

const P = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="${DRAWING}" xmlns:r="${OFFICE}/relationships"`;
const WIDE = 12_192_000;
const HIGH = 6_858_000;
const EDGE = 685_800;
const FULL = WIDE - 2 * EDGE;
const HALF = (FULL - 457_200) / 2;
const TOP = 1_600_200;
const BODY = 4_343_400;

const box = ([x, y, w, h]) =>
  `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
/** A place to click and type. `at` is left out where it is as in the master. */
const place = (
  id,
  name,
  type,
  { at, index, text = "", body = "", list = "" },
) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${type ? ` type="${type}"` : ""}${index ? ` idx="${index}"` : ""}/></p:nvPr></p:nvSpPr><p:spPr>${at ? box(at) : ""}</p:spPr><p:txBody><a:bodyPr${body}><a:normAutofit/></a:bodyPr><a:lstStyle>${list}</a:lstStyle><a:p>${text ? `<a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r>` : '<a:endParaRPr lang="en-US"/>'}</a:p></p:txBody></p:sp>`;
const shapes = (inside) =>
  `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inside}</p:spTree></p:cSld>`;
const sized = (size, more = "") =>
  `<a:lvl1pPr marL="0" indent="0"${more}><a:buNone/><a:defRPr sz="${size * 100}"/></a:lvl1pPr>`;
const TITLE = "Click to add title";
const TEXT = "Click to add text";

const LAYOUTS = [
  [
    "title",
    "Title slide",
    place(2, "Title", "ctrTitle", {
      at: [EDGE, 2_011_680, FULL, 1_463_040],
      text: TITLE,
      body: ' anchor="b"',
      list: sized(44),
    }) +
      place(3, "Subtitle", "subTitle", {
        at: [EDGE, 3_611_880, FULL, 914_400],
        index: 1,
        text: "Click to add subtitle",
        list: sized(20),
      }),
  ],
  [
    "obj",
    "Title and text",
    place(2, "Title", "title", { text: TITLE }) +
      place(3, "Text", "", { index: 1, text: TEXT }),
  ],
  [
    "secHead",
    "Section",
    place(2, "Title", "title", {
      at: [EDGE, 2_377_440, FULL, 1_554_480],
      text: TITLE,
      body: ' anchor="ctr"',
      list: sized(36),
    }),
  ],
  [
    "twoObj",
    "Two columns",
    place(2, "Title", "title", { text: TITLE }) +
      place(3, "Left", "", {
        at: [EDGE, TOP, HALF, BODY],
        index: 1,
        text: TEXT,
      }) +
      place(4, "Right", "", {
        at: [WIDE - EDGE - HALF, TOP, HALF, BODY],
        index: 2,
        text: TEXT,
      }),
  ],
  [
    "picTx",
    "Text and picture",
    place(2, "Title", "title", {
      at: [EDGE, 457_200, HALF, 914_400],
      text: TITLE,
    }) +
      place(3, "Text", "body", {
        at: [EDGE, TOP, HALF, BODY],
        index: 1,
        text: TEXT,
      }) +
      place(4, "Picture", "pic", {
        at: [WIDE / 2, 0, WIDE / 2, HIGH],
        index: 2,
        text: "Click to add a picture",
        list: sized(16),
      }),
  ],
  ["titleOnly", "Title only", place(2, "Title", "title", { text: TITLE })],
  ["blank", "Empty", ""],
];
const level = (n, size) =>
  `<a:lvl${n}pPr marL="${n * 285_750}" indent="-285750" algn="l"><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="${n === 1 ? 900 : 400}"/></a:spcBef><a:buFont typeface="${FONT}"/><a:buChar char="•"/><a:defRPr sz="${size * 100}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n}pPr>`;
const master = `<p:sldMaster ${P}>${shapes(
  place(2, "Title", "title", {
    at: [EDGE, 457_200, FULL, 914_400],
    text: TITLE,
    body: ' anchor="ctr"',
  }) +
    place(3, "Text", "body", {
      at: [EDGE, TOP, FULL, BODY],
      index: 1,
      text: TEXT,
    }),
).replace(
  "<p:cSld>",
  '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>',
)}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${LAYOUTS.map((_, i) => `<p:sldLayoutId id="${2_147_483_649 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:buNone/><a:defRPr sz="3000" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${[20, 18, 16, 14, 14].map((size, i) => level(i + 1, size)).join("")}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const layoutPath = (i) => `ppt/slideLayouts/slideLayout${i + 1}.xml`;
save(
  "pptx",
  "ppt/presentation.xml",
  {
    "ppt/presentation.xml": [
      "presentationml.presentation.main",
      `<p:presentation ${P}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="${WIDE}" cy="${HIGH}"/><p:notesSz cx="${HIGH}" cy="9144000"/></p:presentation>`,
    ],
    "ppt/slideMasters/slideMaster1.xml": ["presentationml.slideMaster", master],
    ...Object.fromEntries(
      LAYOUTS.map(([type, name, inside], i) => [
        layoutPath(i),
        [
          "presentationml.slideLayout",
          `<p:sldLayout ${P} type="${type}" preserve="1">${shapes(inside).replace("<p:cSld>", `<p:cSld name="${name}">`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
        ],
      ]),
    ),
    "ppt/slides/slide1.xml": [
      "presentationml.slide",
      `<p:sld ${P}>${shapes(place(2, "Title", "ctrTitle", {}) + place(3, "Subtitle", "subTitle", { index: 1 }))}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    ],
    "ppt/theme/theme1.xml": ["theme", theme],
  },
  {
    "ppt/presentation.xml": [
      ["slideMaster", "slideMasters/slideMaster1.xml"],
      ["slide", "slides/slide1.xml"],
      ["theme", "theme/theme1.xml"],
    ],
    "ppt/slideMasters/slideMaster1.xml": [
      ...LAYOUTS.map((_, i) => [
        "slideLayout",
        `../slideLayouts/slideLayout${i + 1}.xml`,
      ]),
      ["theme", "../theme/theme1.xml"],
    ],
    ...Object.fromEntries(
      LAYOUTS.map((_, i) => [
        layoutPath(i),
        [["slideMaster", "../slideMasters/slideMaster1.xml"]],
      ]),
    ),
    "ppt/slides/slide1.xml": [
      ["slideLayout", "../slideLayouts/slideLayout1.xml"],
    ],
  },
);
