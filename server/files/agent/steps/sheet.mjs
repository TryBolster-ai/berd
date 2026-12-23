/* What an agent can do in an open spreadsheet. The editor carries these out, see
   office/src/commands/sheet.js, which has the same list.

   `sheet` is asked for every time: the person may open another sheet while the agent
   still writes, and "the one that is open" would be the wrong one. */

import {
  aCell,
  ALIGN,
  all,
  BORDERS,
  between,
  CHARTS,
  cellsOfValues,
  colorsIn,
  formatOfNumbers,
  HIGHEST,
  KINDS,
  linesIn,
  listFits,
  MOST_FROZEN,
  MOST_INSERTED,
  oneOf,
  placesIn,
  RULES,
  rowsOfValues,
  sizeOfLines,
  sortColumns,
  VALIGN,
} from "./sheetChecks.mjs";

const needs = (type, help) => ({ type, help });
const may = (type, help) => ({ type, help, optional: true });

const sheet = needs("text", "the name of the sheet");
const range = needs("text", 'cells such as "A1:C9"');

export const SHEET_STEPS = {
  setRows: {
    help: "Fills in rows of cells at once, best for tables. Values are numbers, texts, true or false, and formulas like =SUM(B2:B9) with English names and commas. Write dates like 2025-03-31, shares like 12%. Every other text stays as it is: 0041 keeps its zeros. An apostrophe in front keeps a text that begins with = a text. null leaves a cell alone, an empty text empties it.",
    fields: {
      sheet,
      at: needs("text", 'the first cell, such as "A1"'),
      rows: needs("list", '[["Month", "Revenue"], ["2025-01-31", 1200.5]]'),
    },
    check: all(aCell("at"), rowsOfValues),
  },
  setCells: {
    help: "Fills in single cells, with the same values as setRows. A range gets the same value everywhere, and a formula is moved along, as when somebody fills it down: write it for the first cell.",
    fields: {
      sheet,
      cells: needs("values", '{"B2": 120, "D2:D13": "=B2-C2"}'),
    },
    check: cellsOfValues,
  },
  copyCells: {
    help: "Copies cells with their formulas and looks. Colours by rule and lists of allowed values do not come along.",
    fields: {
      sheet,
      range,
      to: needs("text", "the first cell of the copy"),
      toSheet: may("text", "another sheet"),
    },
    check: placesIn("range", "to"),
  },
  clearCells: {
    help: "Empties cells. How they look stays.",
    fields: {
      sheet,
      range,
      looks: may("yes", "true to take away colours, formats and borders too"),
    },
    check: placesIn("range"),
  },
  formatCells: {
    help: "Changes how cells look. What is left out stays as it is.",
    fields: {
      sheet,
      range,
      format: may(
        "text",
        'how numbers and dates show, such as "#,##0.00", "0%", "yyyy-mm-dd", "#,##0 \\"SF\\"" for a unit, or "@" for text',
      ),
      bold: may("yes", "true or false"),
      italic: may("yes", "true or false"),
      underline: may("yes", "true or false"),
      strike: may("yes", "true or false"),
      size: may("number", "of the letters, such as 11"),
      font: may("text", "its name"),
      color: may("text", 'of the text, such as "#1c1a1b"'),
      fill: may("text", 'behind the text, such as "#fff3e2", or "none"'),
      align: may("text", ALIGN.join(", ")),
      valign: may("text", VALIGN.join(", ")),
      wrap: may("yes", "true to break long texts into lines"),
      border: may("text", `${BORDERS.join(", ")}, which takes them away`),
      borderColor: may("text", 'such as "#d1cdce"'),
      merge: may("yes", "true makes one cell of them, false undoes that"),
    },
    check: all(
      placesIn("range"),
      formatOfNumbers,
      colorsIn("color", "fill", "borderColor"),
      oneOf("align", ALIGN),
      oneOf("valign", VALIGN),
      oneOf("border", BORDERS),
      between("size", 1, HIGHEST),
    ),
  },
  setSize: {
    help: "Changes how wide columns or how high rows are, or hides them.",
    fields: {
      sheet,
      range: needs("text", 'columns like "A:D" or rows like "5:6"'),
      size: may(
        ["number", "text"],
        '"fit" for what is in them, or a number: letters for columns, points for rows',
      ),
      hidden: may("yes", "true hides them, false shows them"),
    },
    check: all(linesIn(), sizeOfLines),
  },
  freeze: {
    help: "Keeps the first rows and columns in view. 0 lets go.",
    fields: {
      sheet,
      rows: may("number", "how many"),
      columns: may("number", "how many"),
    },
    check: all(
      between("rows", 0, MOST_FROZEN, true),
      between("columns", 0, MOST_FROZEN, true),
    ),
  },
  insert: {
    help: "Puts in empty rows or columns. What was there moves down or to the right, and formulas and charts follow.",
    fields: {
      sheet,
      range: needs("text", '"5:6" for two rows above row 5, or "C:C"'),
    },
    check: linesIn(MOST_INSERTED),
  },
  remove: {
    help: "Takes out rows or columns with all that is in them. The rest moves up, so start with the last ones.",
    fields: { sheet, range: needs("text", 'such as "5:6" or "C:C"') },
    check: linesIn(),
  },
  sort: {
    help: "Puts rows in order. Give the whole table, or rows get torn apart. Leave out a row with totals.",
    fields: {
      sheet,
      range,
      by: needs("list", '[{"column": "B", "down": true}, {"column": "A"}]'),
      header: may("yes", "false when the first row is not headings"),
    },
    check: all(sortColumns, placesIn("range")),
  },
  filter: {
    help: "Shows only some rows, without changing them. Several columns take several steps.",
    fields: {
      sheet,
      range: may("text", "the whole table with its headings"),
      column: may("text", 'the one to look at, such as "B"'),
      show: may(
        ["text", "list"],
        'a condition like ">100", or the values to show as they appear, ["Open", "Late"]',
      ),
      off: may("yes", "true shows every row again"),
    },
    check: placesIn("range"),
  },
  makeTable: {
    help: "Makes a table of cells with headings, with stripes and filters.",
    fields: { sheet, range },
    check: placesIn("range"),
  },
  addSheet: {
    help: "Adds an empty sheet at the end.",
    fields: { name: needs("text", "a name no other sheet has") },
  },
  copySheet: {
    help: "Copies a sheet with everything in it.",
    fields: { sheet, name: needs("text", "a name for the copy") },
  },
  changeSheet: {
    help: "Renames, moves, hides or shows a sheet.",
    fields: {
      sheet,
      name: may("text", "a new name"),
      before: may("text", 'the sheet it should stand before, or "end"'),
      hidden: may("yes", "true hides it, false shows it"),
    },
  },
  deleteSheet: {
    help: "Deletes a sheet with everything in it.",
    fields: { sheet },
  },
  nameCells: {
    help: "Gives cells a name that formulas can use.",
    fields: { sheet, range, name: needs("text", 'such as "tax_rate"') },
    check: placesIn("range"),
  },
  addChart: {
    help: "Adds a chart. The first column of the data has the labels and the first row the names. Put it where no cells are filled in.",
    fields: {
      sheet,
      type: needs("text", CHARTS.join(", ")),
      data: needs(
        "text",
        'cells with headings, such as "A1:C13", without totals. Another sheet goes in front: "Data!A1:C13"',
      ),
      at: needs("text", "the cell for its top left corner"),
      title: may("text", "what it shows"),
      across: may("text", "a title for the axis at the bottom"),
      up: may("text", "a title for the axis at the side"),
      seriesInRows: may(
        "yes",
        "true when each row is a line of its own. Left out, the longer side of the data goes along the bottom",
      ),
      width: may("number", "in pixels, 560 if left out"),
      height: may("number", "in pixels, 320 if left out"),
    },
    check: all(
      aCell("at"),
      oneOf("type", CHARTS),
      between("width", 100, 3_000),
      between("height", 100, 3_000),
    ),
  },
  removeChart: {
    help: "Takes a chart out.",
    fields: { sheet, number: needs("number", "its number in the list") },
  },
  highlight: {
    help: "Colours cells by a rule that goes on working when values change. Red if no colour is given.",
    fields: {
      sheet,
      range,
      when: may("text", RULES.join(", ")),
      value: may(
        ["number", "text"],
        'what to compare with, a date like 2025-03-31. For formula, one for the first cell that is true or false, such as "=AND($D2<TODAY(),$E2<>\\"Done\\")", which can colour whole rows. For top and bottom, how many',
      ),
      value2: may(["number", "text"], "the upper end for between"),
      fill: may("text", 'such as "#fde2e1"'),
      color: may("text", "of the text"),
      bold: may("yes", "true or false"),
      clear: may("yes", "true takes away the rules these cells have, first"),
    },
    check: all(
      placesIn("range"),
      oneOf("when", RULES),
      colorsIn("fill", "color"),
    ),
  },
  allowOnly: {
    help: "Lets cells take only some values. A list gives them a drop-down.",
    fields: {
      sheet,
      range,
      kind: needs("text", KINDS.join(", ")),
      list: may(
        "list",
        '["Open", "Done"], or one range that has the values, ["Lists!A2:A9"]',
      ),
      from: may(["number", "text"], "the smallest number or first date"),
      to: may(["number", "text"], "the largest number or last date"),
      message: may("text", "what somebody reads who writes something else"),
    },
    check: all(placesIn("range"), oneOf("kind", KINDS), listFits),
  },
  note: {
    help: "Puts a note at a cell.",
    fields: {
      sheet,
      cell: needs("text", 'such as "B4"'),
      text: needs("text", "what it says"),
    },
    check: aCell("cell"),
  },
};
