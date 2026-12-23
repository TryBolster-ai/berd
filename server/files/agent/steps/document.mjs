/* What an agent can do in an open document. The editor carries these out, see
   office/src/commands/document.js, which has the same list. Paragraphs and tables have the
   number they had when the agent read the document, whatever the steps before did and
   whatever others typed since.

   A wrong value goes back to the model, which then tries again. In the editor it would be
   too late for that, so everything that can be checked without the document is checked
   here. */

const COLOR =
  /^(#?[\da-f]{6}|automatic|black|white|gr[ae]y|red|orange|yellow|green|teal|blue|navy|purple|pink|brown)$/i;
const HIGHLIGHTS =
  "yellow green cyan magenta blue red darkBlue darkCyan darkGreen darkMagenta darkRed darkYellow darkGray lightGray black white none".split(
    " ",
  );
const PAPERS = ["A3", "A4", "A5", "Letter", "Legal", "Tabloid"];
const LISTS = ["bullet", "number", "clauses", "none"];

const isNumber = (value) => Number.isFinite(value);
const isYes = (value) => typeof value === "boolean";
const isText = (value) => typeof value === "string";
const within = (least, most) => (value) =>
  isNumber(value) && value >= least && value <= most;
/** From 1, as people count. */
const isPlace = (value) =>
  Number.isInteger(Number(value)) && Number(value) >= 1;
/** What a cell says. Models leave out the empty ones. */
const isCell = (value) => value == null || isText(value) || isNumber(value);
/** As in Word. */
const MOST_COLUMNS = 63;

/** Everything a step can say about how something looks, with what it has to be. */
const LOOK = {
  bold: [isYes, "true or false"],
  italic: [isYes, "true or false"],
  underline: [isYes, "true or false"],
  strike: [isYes, "true or false"],
  color: [(v) => COLOR.test(v), 'like "#1f4e9e", or "automatic"'],
  highlight: [(v) => HIGHLIGHTS.includes(v), HIGHLIGHTS.join(", ")],
  size: [within(1, 400), "points"],
  font: [isText, "the name of a font"],
  align: [
    (v) => ["left", "center", "right", "justify"].includes(v),
    "left, center, right or justify",
  ],
  spaceBefore: [within(0, 400), "points, up to 400"],
  spaceAfter: [within(0, 400), "points, up to 400"],
  lineSpacing: [within(0.5, 10), "such as 1.5"],
  indent: [within(-5, 20), "cm"],
  firstLine: [within(-20, 20), "cm, less than 0 to hang"],
  newPage: [isYes, "true to begin a new page there"],
  keepWithNext: [isYes, "true or false"],
};
const MORE = {
  style: [isText, 'the name of a style, such as "Heading 2"'],
  list: [
    (v) => LISTS.includes(v),
    'bullet, number, or clauses for contracts (1. then 1.1 then (a) then (i)). Never write "1." or "-" yourself',
  ],
  level: [within(1, 9), "of the list, from 1"],
};

/** What of it the editor can suggest. It has no suggestions for how paragraphs, tables and
    pages look, and its published interface for agents skips lists, columns and headers as
    well: rejecting those left them as they were. Checked by rejecting every step here. */
const ON_WORDS = "bold italic underline strike color highlight size font".split(
  " ",
);
const isMoreThanWords = ({ look = {} }) =>
  Object.keys(look).some((name) => !ON_WORDS.includes(name));

/** What is wrong with a set of named values, in words for the model. */
const wrongIn = (values, known) => {
  for (const [name, value] of Object.entries(values)) {
    if (!known[name])
      return `there is no "${name}" here, only ${Object.keys(known).join(", ")}`;
    const [isRight, help] = known[name];
    if (!isRight(value)) return `"${name}" should be ${help}`;
  }
};
const wrongNumbers = (list = []) => {
  const wrong = list.find((one) => {
    const [, from, to] = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(one) ?? [];
    return !from || Number(to ?? from) < Number(from);
  });
  if (wrong !== undefined)
    return `"${wrong}" is not a number, or numbers like "5-9"`;
};
/** @param name of the field, whose rows or columns are counted from 1 */
const wrongPlaces = (name, list = []) =>
  list.every(isPlace)
    ? undefined
    : `"${name}" should be numbers from 1, as in [3, 4]`;
const wrongWidths = (list = []) =>
  list.every(within(0.01, 10_000))
    ? undefined
    : '"widths" should be numbers such as [50, 25, 25]';
const wrongAfter = ({ after: place = 0 }) =>
  Number.isInteger(place) && place >= 0
    ? undefined
    : '"after" should be a number from 0';
/** @param lines rows of a table, or columns, each with its cells */
const wrongLines = (lines) => {
  if (lines.length === 0 || lines.some((line) => !Array.isArray(line)))
    return 'write a list for each, as in [["a", "b"], ["c", "d"]]';
  if (!lines.flat().every(isCell)) return "every cell should be a text";
};
const wrongTable = (rows) =>
  wrongLines(rows) ??
  (rows.some((row) => row.length > MOST_COLUMNS)
    ? `a table has at most ${MOST_COLUMNS} columns`
    : undefined);

const listed = (known) =>
  Object.entries(known)
    .map(([name, [, help]]) => `"${name}" (${help})`)
    .join(", ");

const after = {
  type: ["number", "text"],
  help: "the number it goes below, 0 for the top, or words that are only there. Left out: the end",
  optional: true,
};
const number = { type: "number", help: "its number" };
const paragraphs = {
  type: "list",
  help: 'numbers, and stretches such as [2, "5-9"]',
};
const table = { type: "number", help: "the number of the table" };
const words = {
  type: "text",
  help: "words that are there, letter for letter",
};
const styled = { ...LOOK, style: MORE.style };
const text = {
  type: "text",
  help: "with **bold**, *italic* and [links](https://…)",
};
const widths = {
  type: "list",
  help: "how the columns share the width, such as [50, 25, 25]",
  optional: true,
};
const edge = {
  text: {
    type: "text",
    help: 'the words, where {page} and {pages} become numbers, as in "Page {page} of {pages}". Empty takes it away',
  },
  look: { type: "values", help: "see addText", optional: true },
};
const wrongLook = ({ look = {} }) => wrongIn(look, LOOK);

export const DOCUMENT_STEPS = {
  addText: {
    help: "Adds paragraphs. New ones look like the document when you use its styles, so leave out everything else unless they ask for it. Never add empty paragraphs for space.",
    fields: {
      paragraphs: {
        type: "list",
        help: `[{"text": "...", ...}, ...]. The text is ${text.help}. Beside it can be ${listed({ ...MORE, ...LOOK })}`,
      },
      after,
    },
    check: ({ paragraphs: all }) => {
      for (const one of all) {
        if (isText(one)) continue;
        if (!isText(one?.text)) return 'every paragraph needs a "text"';
        const { text: _, ...rest } = one;
        const wrong = wrongIn(rest, { ...MORE, ...LOOK });
        if (wrong) return wrong;
      }
    },
  },
  rewrite: {
    help: "Gives one paragraph new words. It keeps its style, and what stays the same keeps its look, so write the marks that were there again. Use this for every change to the words of a paragraph that replaceText is too small for.",
    fields: {
      paragraph: number,
      text: {
        type: "text",
        help: `the whole paragraph as it should be, ${text.help}. A second line becomes a paragraph below`,
      },
    },
  },
  replaceText: {
    help: 'Replaces words wherever they are, also in tables, headers and footnotes. The new ones look like the old ones. Best for names, typos and other small things. It takes whole words, so "hole" leaves "whole" alone, and finds every place: when only one is meant, give the words around it too.',
    fields: {
      find: words,
      replace: { type: "text", help: "the new words, without marks" },
      paragraphs: {
        ...paragraphs,
        help: `only in these: ${paragraphs.help}`,
        optional: true,
      },
    },
    check: (step) => {
      if (!step.find) return '"find" is empty';
      // The lines would run together, as in "Main StreetPortland".
      if (step.replace.includes("\n"))
        return '"replace" goes on one line, use rewrite for more';
      return wrongNumbers(step.paragraphs);
    },
  },
  delete: {
    help: "Deletes paragraphs and tables.",
    fields: { paragraphs },
    check: (step) => wrongNumbers(step.paragraphs),
  },
  format: {
    countsAtOnce: isMoreThanWords,
    help: 'Changes how paragraphs look, or only some words in them. With "words" and no "paragraphs" it is everywhere they are.',
    fields: {
      paragraphs: { ...paragraphs, optional: true },
      words: { ...words, optional: true },
      look: {
        type: "values",
        help: 'as beside the text in addText, without "list" and "level"',
      },
    },
    check: (step) =>
      step.paragraphs || step.words
        ? (wrongNumbers(step.paragraphs) ?? wrongIn(step.look, styled))
        : 'say which "paragraphs" or "words"',
  },
  changeStyle: {
    countsAtOnce: true,
    help: "Changes a style, and with it everything that has it. The best way to change all headings, or the font or size of the whole document (Normal).",
    fields: {
      style: { type: "text", help: "its name" },
      look: { type: "values", help: "see addText" },
    },
    check: wrongLook,
  },
  makeList: {
    countsAtOnce: true,
    help: "Makes a list of paragraphs that are there, or takes it away.",
    fields: {
      paragraphs,
      kind: { type: "text", help: LISTS.join(", ") },
      levels: {
        type: "list",
        help: "one for each, from 1, as in [1, 2, 2]",
        optional: true,
      },
    },
    check: (step) =>
      wrongNumbers(step.paragraphs) ??
      wrongIn({ list: step.kind }, { list: MORE.list }) ??
      ((step.levels ?? []).every(within(1, 9))
        ? undefined
        : '"levels" should be numbers from 1 to 9'),
  },
  addTable: {
    help: "Adds a table. Numbers go to the right by themselves.",
    fields: {
      rows: { type: "list", help: '[["What", "Price"], ["Roof", "1,200"]]' },
      after,
      header: {
        type: "yes",
        help: "whether the first row is a heading. Left out: true",
        optional: true,
      },
      widths,
    },
    check: ({ rows, widths: share }) => wrongTable(rows) ?? wrongWidths(share),
  },
  fillTable: {
    help: "Writes in cells that are there.",
    fields: {
      table,
      cells: {
        type: "list",
        help: '[{"row": 2, "column": 1, "text": "Shingles"}]. Rows are counted as you were shown them, and columns are the cells of that row',
      },
    },
    check: ({ cells }) =>
      // Without a text the cell would lose the one it has.
      cells.every(
        (c) =>
          isPlace(c?.row) &&
          isPlace(c.column) &&
          c.text != null &&
          isCell(c.text),
      )
        ? undefined
        : 'every cell needs a "row", a "column" and a "text"',
  },
  addRows: {
    help: "Adds rows with their text. After steps that add or remove rows or columns the others in that table have new numbers.",
    fields: {
      table,
      rows: { type: "list", help: '[["Flashing", "340"]]' },
      after: {
        type: "number",
        help: "the row they go below, 0 for the top. Left out: the end",
        optional: true,
      },
    },
    check: (step) => wrongTable(step.rows) ?? wrongAfter(step),
  },
  addColumns: {
    countsAtOnce: true,
    help: "Adds columns with their text, from the top cell down.",
    fields: {
      table,
      columns: { type: "list", help: '[["Date", "2 May", "3 May"]]' },
      after: {
        type: "number",
        help: "the column they go beside, 0 for the front. Left out: the end",
        optional: true,
      },
    },
    check: (step) => wrongLines(step.columns) ?? wrongAfter(step),
  },
  removeRows: {
    help: "Takes rows away.",
    fields: { table, rows: { type: "list", help: "[3, 4]" } },
    check: ({ rows }) => wrongPlaces("rows", rows),
  },
  removeColumns: {
    countsAtOnce: true,
    help: "Takes columns away.",
    fields: { table, columns: { type: "list", help: "[2]" } },
    check: ({ columns }) => wrongPlaces("columns", columns),
  },
  formatTable: {
    countsAtOnce: (step) =>
      isMoreThanWords(step) ||
      step.widths !== undefined ||
      step.header !== undefined,
    help: "Changes how a table looks, or only some rows and columns of it.",
    fields: {
      table,
      rows: { type: "list", help: "[1]", optional: true },
      columns: { type: "list", help: "[3]", optional: true },
      look: {
        type: "values",
        help: 'see addText, and "fill" for the colour behind the cells, or "none"',
        optional: true,
      },
      widths,
      header: {
        type: "yes",
        help: "whether the first row is a heading",
        optional: true,
      },
    },
    check: ({ look = {}, rows, columns, widths: share }) =>
      wrongPlaces("rows", rows) ??
      wrongPlaces("columns", columns) ??
      wrongWidths(share) ??
      wrongIn(look, {
        ...LOOK,
        fill: [
          (v) => v === "none" || COLOR.test(v),
          'like "#d9e2f3", or "none"',
        ],
      }),
  },
  setPage: {
    countsAtOnce: true,
    help: "Changes the pages of the whole document.",
    fields: {
      size: { type: "text", help: PAPERS.join(", "), optional: true },
      landscape: { type: "yes", help: "true or false", optional: true },
      margins: {
        type: "values",
        help: '{"top": 2.5, "right": 2, "bottom": 2.5, "left": 2} in cm, or some of them',
        optional: true,
      },
      columns: { type: "number", help: "1, 2 or 3", optional: true },
    },
    check: ({ size, margins = {}, columns = 1 }) => {
      if (size && !PAPERS.includes(size))
        return `"size" should be one of ${PAPERS.join(", ")}`;
      if (!(Number.isInteger(columns) && columns >= 1 && columns <= 6))
        return '"columns" should be a number from 1 to 6';
      const cm = [(v) => isNumber(v) && v >= 0 && v <= 15, "0 to 15 cm"];
      return wrongIn(margins, { top: cm, right: cm, bottom: cm, left: cm });
    },
  },
  setHeader: {
    countsAtOnce: true,
    help: "Writes what stands above the text on every page.",
    fields: edge,
    check: wrongLook,
  },
  setFooter: {
    countsAtOnce: true,
    help: "Writes what stands below it, such as page numbers.",
    fields: edge,
    check: wrongLook,
  },
  addContents: {
    countsAtOnce: true,
    help: "Adds a table of contents, made from the paragraphs with heading styles. Put it after steps that change headings.",
    fields: {
      after,
      levels: {
        type: "number",
        help: "how many levels of headings. Left out: 3",
        optional: true,
      },
    },
    check: ({ levels = 3 }) =>
      within(1, 9)(levels)
        ? undefined
        : '"levels" should be a number from 1 to 9',
  },
  updateContents: {
    countsAtOnce: true,
    help: "Brings a table of contents that is there up to date.",
    fields: {},
  },
  addFootnote: {
    help: "Adds a footnote right behind some words.",
    fields: {
      words,
      paragraph: { ...number, optional: true },
      text: { type: "text", help: "what the footnote says" },
    },
  },
  suggest: {
    help: "Makes all the steps of this answer suggestions, which they accept or reject one by one. Use it when they ask for suggestions or proposals, or to see what would change.",
    fields: {},
  },
  settleSuggestions: {
    countsAtOnce: true,
    help: "Accepts or rejects every suggested change in the document, only when they ask for that.",
    fields: { accept: { type: "yes", help: "true or false" } },
  },
};
