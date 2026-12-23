import { DRAWING, FONT, OFFICE, save, theme } from "./parts.mjs";

/* A deck: widescreen, with the layouts one uses. */

const P = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="${DRAWING}" xmlns:r="${OFFICE}/relationships"`;
const WIDE = 12_192_000;
const HIGH = 6_858_000;
const EDGE = 685_800;
const GAP = 457_200;
const FULL = WIDE - 2 * EDGE;
const HALF = (FULL - GAP) / 2;
const THIRD = (FULL - 2 * GAP) / 3;
const TOP = 1_600_200;
const BODY = 4_343_400;
/** Of the words over a column. */
const HEADING = 457_200;

const box = ([x, y, w, h]) =>
  `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const filled = (color) =>
  `<a:solidFill><a:schemeClr val="${color}"/></a:solidFill>`;
/** A place to click and type. `at` is left out where it is as in the master. */
const place = (
  id,
  name,
  type,
  { at, index, text = "", body = "", list = "" },
) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${type ? ` type="${type}"` : ""}${index ? ` idx="${index}"` : ""}/></p:nvPr></p:nvSpPr><p:spPr>${at ? box(at) : ""}</p:spPr><p:txBody><a:bodyPr${body}><a:normAutofit/></a:bodyPr><a:lstStyle>${list}</a:lstStyle><a:p>${text ? `<a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r>` : '<a:endParaRPr lang="en-US"/>'}</a:p></p:txBody></p:sp>`;
/** The number of the slide, small and at the bottom. A slide only shows it when somebody
    puts it in, but then every layout has to have a place for it. */
const number = (color = "tx2") =>
  `<p:sp><p:nvSpPr><p:cNvPr id="90" name="Slide number"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr>${box([WIDE - EDGE - 914_400, 6_309_360, 914_400, 320_040])}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="1200">${filled(color)}</a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:fld id="{8A7F1B52-0C3E-4D7A-9B61-5E2D4C1A9F30}" type="slidenum"><a:rPr lang="en-US"/><a:t>1</a:t></a:fld><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
/** Colour that is part of the layout. Nobody can type in it or move it by accident. */
const block = (id, at, color) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Colour"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${box(at)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${filled(color)}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
const background = (color) =>
  `<p:bg><p:bgPr>${filled(color)}<a:effectLst/></p:bgPr></p:bg>`;
const shapes = (inside, behind = "") =>
  `<p:cSld>${behind}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inside}</p:spTree></p:cSld>`;
/** Text without bullets. */
const plain = (size, { color, bold, align } = {}) =>
  `<a:lvl1pPr marL="0" indent="0"${align ? ` algn="${align}"` : ""}><a:buNone/><a:defRPr sz="${size * 100}"${bold === undefined ? "" : ` b="${bold ? 1 : 0}"`}>${color ? filled(color) : ""}</a:defRPr></a:lvl1pPr>`;
/** Smaller than in the master, for columns. */
const levels = (sizes) =>
  sizes
    .map(
      (size, i) =>
        `<a:lvl${i + 1}pPr><a:defRPr sz="${size * 100}"/></a:lvl${i + 1}pPr>`,
    )
    .join("");
const NARROW = levels([20, 18, 16, 16, 16]);
const TITLE = "Click to add title";
const TEXT = "Click to add text";

const title = (more = {}) =>
  place(2, "Title", "title", { text: TITLE, ...more });
const column = (id, name, index, x, width) =>
  place(id, name, "", {
    at: [x, TOP, width, BODY],
    index,
    text: TEXT,
    list: NARROW,
  });
/** Words over a column, and the column under them. */
const withHeading = (id, name, index, x) =>
  place(id, `${name} heading`, "body", {
    at: [x, TOP, HALF, HEADING],
    index,
    text: "Click to add a heading",
    body: ' anchor="b"',
    list: plain(20, { bold: true, color: "accent1" }),
  }) +
  place(id + 1, name, "", {
    at: [x, TOP + HEADING + 91_440, HALF, BODY - HEADING - 91_440],
    index: index + 1,
    text: TEXT,
    list: NARROW,
  });
const RIGHT = WIDE - EDGE - HALF;

/* What an agent builds a deck from too, so there is one for each thing that people say
   on a slide, and the names say what it is for. All colours are the theme's: with other
   colours in the theme the whole deck changes. `type` is PowerPoint's own word, where it
   has one for the same thing. */
const LAYOUTS = [
  {
    type: "title",
    name: "Title slide",
    inside:
      block(9, [0, 0, 274_320, HIGH], "accent1") +
      place(2, "Title", "ctrTitle", {
        at: [EDGE, 1_554_480, FULL, 2_057_400],
        text: TITLE,
        body: ' anchor="b"',
        list: plain(54),
      }) +
      place(3, "Subtitle", "subTitle", {
        at: [EDGE, 3_749_040, FULL, 1_005_840],
        index: 1,
        text: "Click to add subtitle",
        list: plain(24, { color: "tx2" }),
      }),
  },
  {
    type: "obj",
    name: "Title and text",
    inside: title() + place(3, "Text", "", { index: 1, text: TEXT }),
  },
  {
    type: "secHead",
    name: "Section",
    color: "accent1",
    inside:
      title({
        at: [EDGE, 1_828_800, FULL, 1_783_080],
        body: ' anchor="b"',
        list: plain(48, { color: "bg1" }),
      }) +
      place(3, "Text", "body", {
        at: [EDGE, 3_749_040, FULL, 1_005_840],
        index: 1,
        text: TEXT,
        list: plain(20, { color: "bg1" }),
      }),
  },
  {
    type: "twoObj",
    name: "Two columns",
    inside:
      title() +
      column(3, "Left", 1, EDGE, HALF) +
      column(4, "Right", 2, RIGHT, HALF),
  },
  {
    type: "twoTxTwoObj",
    name: "Comparison",
    inside:
      title() +
      withHeading(3, "Left", 1, EDGE) +
      withHeading(5, "Right", 3, RIGHT),
  },
  {
    name: "Three columns",
    inside:
      title() +
      ["Left", "Middle", "Right"]
        .map((name, i) =>
          column(3 + i, name, 1 + i, EDGE + i * (THIRD + GAP), THIRD),
        )
        .join(""),
  },
  {
    type: "picTx",
    name: "Text and picture",
    inside:
      title({ at: [EDGE, 457_200, HALF, 914_400] }) +
      place(3, "Text", "body", {
        at: [EDGE, TOP, HALF, BODY],
        index: 1,
        text: TEXT,
        list: NARROW,
      }) +
      place(4, "Picture", "pic", {
        at: [WIDE / 2 + GAP / 2, 0, WIDE / 2 - GAP / 2, HIGH],
        index: 2,
        text: "Click to add a picture",
        list: plain(16),
      }),
    number: false,
  },
  {
    name: "Big number",
    inside:
      title() +
      place(3, "Number", "body", {
        at: [EDGE, 1_828_800, FULL, 2_011_680],
        index: 1,
        text: "0%",
        body: ' anchor="b"',
        list: plain(138, { bold: true, color: "accent1" }),
      }) +
      place(4, "What it means", "body", {
        at: [EDGE, 3_931_920, FULL, 1_371_600],
        index: 2,
        text: TEXT,
        list: plain(24, { color: "tx2" }),
      }),
  },
  {
    name: "Quote",
    color: "bg2",
    inside:
      place(2, "Quote", "title", {
        at: [EDGE + 457_200, 1_188_720, FULL - 914_400, 2_743_200],
        text: "Click to add a quote",
        body: ' anchor="b"',
        list: plain(36, { bold: false }),
      }) +
      place(3, "Who said it", "body", {
        at: [EDGE + 457_200, 4_114_800, FULL - 914_400, 731_520],
        index: 1,
        text: "Click to add a name",
        list: plain(20, { color: "tx2" }),
      }),
  },
  { type: "titleOnly", name: "Title only", inside: title() },
  { type: "blank", name: "Empty", inside: "" },
];
const level = (n, size) =>
  `<a:lvl${n}pPr marL="${n * 285_750}" indent="-285750" algn="l"><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="${n === 1 ? 1000 : 500}"/></a:spcBef><a:buFont typeface="${FONT}"/><a:buChar char="•"/><a:defRPr sz="${size * 100}">${filled("tx1")}<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n}pPr>`;
const master = `<p:sldMaster ${P}>${shapes(
  title({ at: [EDGE, 457_200, FULL, 914_400], body: ' anchor="ctr"' }) +
    place(3, "Text", "body", {
      at: [EDGE, TOP, FULL, BODY],
      index: 1,
      text: TEXT,
    }) +
    number(),
  background("bg1"),
)}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${LAYOUTS.map((_, i) => `<p:sldLayoutId id="${2_147_483_649 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:buNone/><a:defRPr sz="3400" b="1">${filled("tx1")}<a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${[24, 20, 18, 16, 16].map((size, i) => level(i + 1, size)).join("")}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const layout = ({ type, name, color, inside, number: isNumbered = true }) =>
  `<p:sldLayout ${P}${type ? ` type="${type}"` : ""} preserve="1"${type ? "" : ' userDrawn="1"'}>${shapes(
    // On a picture that reaches the edge a number could not be read.
    inside + (isNumbered ? number(color === "accent1" ? "bg1" : "tx2") : ""),
    color && background(color),
  ).replace(
    "<p:cSld>",
    `<p:cSld name="${name}">`,
  )}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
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
      LAYOUTS.map((one, i) => [
        layoutPath(i),
        ["presentationml.slideLayout", layout(one)],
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
