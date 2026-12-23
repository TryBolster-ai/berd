/* Makes columns as wide as what is in them, see grid.js.

   The editor's own way counts every cell. With a title above a table, the first column
   got as wide as the title, and pushed the numbers off the screen. A title may run over
   the empty cells beside it, so here only the rows of the table count. That is from the
   first to the last row with more than one cell filled in. Without any, all of them do. */

const MORE_THAN_A_TITLE = 2;

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in
    @param find `sheet` and `box` for names, see grid.js */
export function createFitting({ core, frame, find }) {
  const { Asc: names } = frame;

  const isOfTable = (sheet, row) => {
    let filled = 0;
    sheet
      .getRange3(row, 0, row, sheet.getColsCount())
      ._foreachNoEmpty((cell) => {
        if (cell.getValueWithoutFormat() !== "") filled += 1;
        // Another value ends the walk, and a long row need not be walked to its end.
        return filled >= MORE_THAN_A_TITLE ? true : undefined;
      });
    return filled >= MORE_THAN_A_TITLE;
  };

  return {
    /** @param range columns such as "A:D" */
    fitColumns(name, range) {
      const sheet = find.sheet(name);
      const { c1, c2 } = find.box(sheet, range);
      const end = sheet.getRowsCount() - 1;
      let [first, last] = [0, end];
      while (first <= end && !isOfTable(sheet, first)) first++;
      while (last > first && !isOfTable(sheet, last)) last--;
      if (first > end) [first, last] = [0, end];
      const view = core.wb.getWorksheet(sheet.getIndex());
      view._autoFitColumnsWidth([new names.Range(c1, first, c2, last)]);
    },
  };
}
