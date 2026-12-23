/* What goes into cells, see sheet.js.

   JSON has numbers, texts and yes or no, but no dates and no formulas. So a text that
   begins with = is a formula, and one that is written like 2025-03-31 is a date. Every
   other text stays the text it is: a phone number keeps its zeros, "1-2" does not become
   a day in January, and an apostrophe in front keeps even "=A1" a text, as it does when
   somebody types. */

import { boxFrom, cellsOf, wholeSheet } from "./address.js";

/** Puts one value into one cell. */
export function put(sheet, address, value) {
  const cell = sheet.GetRange(address);
  // Leaves out a cell in the middle of a row.
  if (value === null || value === undefined) return;
  if (typeof value === "object")
    throw new Error(`${address} got ${JSON.stringify(value)}, not one value`);
  const text = String(value);
  if (typeof value !== "string" || text === "") return void cell.SetValue(text);
  if (/^=./.test(text))
    return void Grid.setFormula(sheet.GetName(), address, text);

  const looks = cell.GetNumberFormat();
  const [year, month, day] = text.split(/\D/).map(Number);
  const there = new Date(Date.UTC(year, month - 1, day));
  const isDate =
    /^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d)?)?$/.test(text) &&
    // Not the 30th of February, which would become a day in March.
    there.getUTCMonth() === month - 1 &&
    there.getUTCDate() === day;
  if (isDate) {
    cell.SetValue(text.replace("T", " "));
    // A column that shows its dates in some way goes on to do so.
    const isShown = /[dmy]/i.test(looks) && looks !== "General";
    const time = text.length > 10 ? " hh:mm" : "";
    cell.SetNumberFormat(isShown ? looks : `${Grid.dateFormat()}${time}`);
    return;
  }
  const isNumber = String(Number(text)) === text;
  const isShare = /^-?\d+(\.\d+)?%$/.test(text);
  const isTime = /^\d{1,2}:\d\d(:\d\d)?$/.test(text);
  if (isNumber || isShare || isTime) return void cell.SetValue(text);

  // Only where it is needed: people see the apostrophe when they click on the cell.
  const plain = text.replace(/^'/, "");
  cell.SetValue(Grid.staysText(plain) ? plain : `'${plain}`);
}

export const VALUE_STEPS = {
  setCells: {
    cells: ({ sheet, cells }) => cellsOf(sheet, Object.keys(cells)),
    run: ({ sheet, cells }) => {
      const where = sheetCalled(sheet);
      const names = Object.keys(cells);
      for (const name of names) {
        const value = cells[name];
        const isFormula = typeof value === "string" && /^=./.test(value);
        if (!name.includes(":")) put(where, name, value);
        else if (isFormula) Grid.setFormula(where.GetName(), name, value);
        else {
          Grid.mustBeFew(where.GetName(), name);
          where
            .GetRange(name)
            .ForEach((cell) => put(where, addressOf(cell), value));
        }
      }
      return `Filled in ${names.length <= 3 ? names.join(", ") : `${names.length} places`} in ${where.GetName()}.`;
    },
  },
  setRows: {
    cells: ({ sheet, at, rows }) => cellsOf(sheet, [boxFrom(at, rows)]),
    run: ({ sheet, at, rows }) => {
      const where = sheetCalled(sheet);
      const start = where.GetRange(at);
      const [row, col] = [start.GetRow(), start.GetCol()];
      rows.forEach((values, r) => {
        if (!Array.isArray(values))
          throw new Error(`Row ${r + 1} of "rows" is not a list of values`);
        values.forEach((value, c) => {
          put(where, `${lettersOf(col + c)}${row + r}`, value);
        });
      });
      const wide = Math.max(1, ...rows.map((values) => values.length));
      const end = `${lettersOf(col + wide - 1)}${row + rows.length - 1}`;
      return `Filled in ${at}:${end} in ${where.GetName()}.`;
    },
  },
  copyCells: {
    // How large it gets is only known in there.
    cells: ({ toSheet, sheet }) => wholeSheet({ sheet: toSheet ?? sheet }),
    run: ({ sheet, range, to, toSheet }) => {
      const from = sheetCalled(sheet);
      const there = sheetCalled(toSheet ?? sheet);
      Grid.copyCells(from.GetName(), range, there.GetName(), to);
      return `Copied ${range} in ${from.GetName()} to ${to} in ${there.GetName()}.`;
    },
  },
  clearCells: {
    cells: ({ sheet, range }) => cellsOf(sheet, [range]),
    run: ({ sheet, range, looks }) => {
      const where = sheetCalled(sheet);
      const cells = where.GetRange(range);
      // The published way to empty cells also takes away how they look. Writing nothing
      // into each of them would never end for whole columns.
      if (looks) cells.Clear();
      else Grid.empty(where.GetName(), range);
      return `Emptied ${range} in ${where.GetName()}.`;
    },
  },
};
