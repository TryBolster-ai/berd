import { wholeSheet } from "./address.js";

/* Rows and columns, and putting them in order, see sheet.js. */

export const LINE_STEPS = {
  insert: {
    cells: wholeSheet,
    run: ({ sheet, range }) => {
      const where = sheetCalled(sheet);
      Grid.insert(where.GetName(), range);
      return `Put in ${range} in ${where.GetName()}.`;
    },
  },
  remove: {
    cells: wholeSheet,
    run: ({ sheet, range }) => {
      const where = sheetCalled(sheet);
      Grid.remove(where.GetName(), range);
      return `Took out ${range} in ${where.GetName()}.`;
    },
  },
  sort: {
    cells: wholeSheet,
    run: ({ sheet, range, by, header = true }) => {
      const where = sheetCalled(sheet);
      const cells = where.GetRange(range);
      if (by.length === 0 || by.length > 3)
        throw new Error(`"by" takes one to three columns`);
      // It goes by what cells show, which formulas may have to be worked out for.
      Grid.calculate();
      const [first, last] = [
        cells.GetCol(),
        cells.GetCol() + cells.GetColumnsCount() - 1,
      ];
      const keys = by.flatMap(({ column, down }) => {
        const key = where.GetRange(`${column}${cells.GetRow()}`);
        if (key.GetCol() < first || key.GetCol() > last)
          throw new Error(`Column ${column} is not in ${range}`);
        return [key, down ? "xlDescending" : "xlAscending"];
      });
      while (keys.length < 6) keys.push(undefined);
      const before = JSON.stringify(cells.GetValue2());
      cells.SetSort(...keys, header ? "xlYes" : "xlNo", "xlSortColumns");
      if (JSON.stringify(cells.GetValue2()) === before)
        return `${range} in ${where.GetName()} is in this order already, or has merged cells, which cannot be sorted.`;
      return `Sorted ${range} in ${where.GetName()}.`;
    },
  },
  filter: {
    cells: wholeSheet,
    run: ({ sheet, range, column, show, off }) => {
      const where = sheetCalled(sheet);
      const name = where.GetName();
      if (off) {
        Grid.showAll(name);
        return `Every row of ${name} shows again.`;
      }
      if (!range) throw new Error(`"filter" needs "range", or "off": true`);
      // It goes by what cells show.
      Grid.calculate();
      if (!column) {
        Grid.filter(name, range, null, []);
        return `${range} in ${name} has filters now.`;
      }
      const wanted = [show ?? []].flat().map(String);
      if (wanted.length === 0)
        throw new Error(`"show" says which values, or a condition like ">100"`);
      const cells = where.GetRange(range);
      const place = where.GetRange(`${column}1`).GetCol() - cells.GetCol();
      if (place < 0 || place >= cells.GetColumnsCount())
        throw new Error(`Column ${column} is not in ${range}`);
      const missing = Grid.filter(name, range, place, wanted);
      // All rows would be gone, which nobody asks for.
      if (missing.length === wanted.length)
        throw new Error(
          `Column ${column} has no cell that shows ${wanted.join(" or ")}`,
        );
      const said = `${name} only shows the rows with ${wanted.join(", ")} in column ${column}.`;
      return missing.length
        ? `${said} There is no ${missing.join(", ")} in it.`
        : said;
    },
  },
  makeTable: {
    cells: wholeSheet,
    run: ({ sheet, range }) => {
      const where = sheetCalled(sheet);
      where.FormatAsTable(range);
      return `${range} in ${where.GetName()} is a table now.`;
    },
  },
};
