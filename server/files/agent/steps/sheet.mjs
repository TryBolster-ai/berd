/* What an agent can do in an open spreadsheet. The editor carries these out, see
   office/src/commands/sheet.js, which has the same list. */

const sheet = {
  type: "text",
  help: "name of the sheet, or left out for the one that is open",
  optional: true,
};

export const SHEET_STEPS = {
  setCells: {
    help: "Fills in cells. A formula starts with =.",
    fields: {
      cells: { type: "values", help: '{"B2": "120", "B3": "=B2*2"}' },
      sheet,
    },
  },
  formatCells: {
    help: "Changes how cells look. What is left out stays as it is.",
    fields: {
      range: { type: "text", help: 'such as "A1:C1"' },
      bold: { type: "yes", help: "true or false", optional: true },
      fill: { type: "text", help: 'a colour like "#fff3e2"', optional: true },
      format: {
        type: "text",
        help: 'a number format like "#,##0.00" or "yyyy-mm-dd"',
        optional: true,
      },
      sheet,
    },
  },
  addSheet: {
    help: "Adds an empty sheet at the end.",
    fields: { name: { type: "text", help: "a name no other sheet has" } },
  },
};
