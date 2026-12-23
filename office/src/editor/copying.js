/* Copies cells for a script, see grid.js: values, formulas that point as far away as
   before, looks and merged cells.

   The published way to copy also takes rules for colours along. But others get it as one
   change, "this went there", and undo had no way to say what was there before: with
   somebody else in the file it did nothing. So each cell is written by itself, as when
   somebody types it. A formula that fills several cells is copied as its values. */

/** A whole column has a million cells, and nobody means all of them. */
const MOST_AT_ONCE = 100_000;

/** @param frame the window that the editor runs in
    @param find `sheet` and `box` for names, see grid.js
    @param formulas see formulas.js */
export function createCopying({ frame, find, formulas }) {
  const { AscCommonExcel: cells } = frame;

  const read = (sheet, row, col) => {
    let found = {};
    sheet._getCellNoEmpty(row, col, (cell) => {
      if (!cell) return;
      const parsed = cell.isFormula() && cell.getFormulaParsed();
      const isAlone = parsed && !parsed.getArrayFormulaRef?.();
      found = {
        look: cell.xfs,
        formula: isAlone ? `=${cell.getFormula()}` : null,
        value: cell.getValueData().value,
      };
    });
    return found;
  };

  const write = (
    sheet,
    name,
    { row, col },
    { look = null, formula, value },
  ) => {
    sheet._getCell(row, col, (cell) => cell.setStyle(look));
    const there = sheet.getRange3(row, col, row, col);
    if (formula) formulas.set(name, there.getName(), formula);
    else if (value)
      there.setValueData(new cells.UndoRedoData_CellValueData(null, value));
    else there.setValue("");
  };

  return {
    copyCells(name, range, toName, to) {
      const from = find.sheet(name);
      const there = find.sheet(toName);
      const box = find.box(from, range);
      const start = find.box(there, to);
      const [down, right] = [start.r1 - box.r1, start.c1 - box.c1];
      const bottom = Math.min(
        box.r2,
        Math.max(box.r1, from.getRowsCount() - 1),
      );
      const last = Math.min(box.c2, Math.max(box.c1, from.getColsCount() - 1));
      if ((bottom - box.r1 + 1) * (last - box.c1 + 1) > MOST_AT_ONCE)
        throw new Error(`${range} has too many cells to copy at once`);

      // All of them first: the two places may overlap.
      const copied = [];
      for (let row = box.r1; row <= bottom; row++)
        for (let col = box.c1; col <= last; col++) {
          const cell = read(from, row, col);
          if (cell.formula)
            cell.formula = formulas.moved(from, cell.formula, down, right);
          copied.push({ row: row + down, col: col + right, cell });
        }
      const merged = from.mergeManager
        .get(box)
        .inner.map(({ bbox: { r1, c1, r2, c2 } }) => [
          r1 + down,
          c1 + right,
          r2 + down,
          c2 + right,
        ]);

      there
        .getRange3(start.r1, start.c1, bottom + down, last + right)
        .unmerge();
      for (const { cell, ...at } of copied) write(there, toName, at, cell);
      for (const place of merged) there.getRange3(...place).merge();
    },
  };
}
