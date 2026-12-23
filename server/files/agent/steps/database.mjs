/* What an agent can do in an open database. HQ itself carries these out, see
   agent/databaseWork.mjs. Removing columns, views and filters are left to the person:
   those decide what everyone else sees. */

/** Columns an agent can make. The others need settings that only a person can choose. */
export const NEW_COLUMNS = [
  "text",
  "number",
  "select",
  "multi",
  "status",
  "date",
  "person",
  "checkbox",
  "link",
  "email",
  "phone",
];

const name = { type: "text", help: "a name no other column has" };

export const DATABASE_STEPS = {
  changeRows: {
    help: "Changes cells, by the name of the column. Name only the cells that change. An empty text empties one. Rows are numbered as you were shown them, whatever other steps you use.",
    fields: {
      rows: {
        type: "list",
        help: '[{"row": 3, "set": {"Status": "Done", "Due": "2026-12-24", "Tags": "urgent, outside"}}]',
      },
    },
  },
  addRows: {
    help: "Adds rows at the end, with everything you know about them. They have no number yet, so nothing else can be done with them in this answer.",
    fields: {
      rows: {
        type: "list",
        help: '[{"Name": "Fix the roof", "Status": "Not started"}]',
      },
    },
  },
  removeRows: {
    help: "Moves rows to the trash.",
    fields: { rows: { type: "list", help: "[3, 7]" } },
  },
  addColumn: {
    help: "Adds a column. A select, multi or status starts with the options you give, and gets those that you use in a row later.",
    fields: {
      name,
      type: { type: "text", help: `one of ${NEW_COLUMNS.join(", ")}` },
      options: { type: "list", help: '["High", "Low"]', optional: true },
    },
  },
  renameColumn: {
    help: "Gives a column another name.",
    fields: { column: { type: "text", help: "its name now" }, name },
  },
};
