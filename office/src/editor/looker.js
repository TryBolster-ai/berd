/* Looks at cells for an agent, see grid.js and commands/sheet/read.js. The published
   interface needs a second for every few thousand cells. */

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in
    @param find `sheet` and `box` for names */
export function createLooker({ core, frame, find }) {
  const { AscCommon: common } = frame;
  const { CellValueType: types } = common;

  /** How a formula looks from where it is, so the same one further down looks the same:
      each cell it names as so many rows and columns away. */
  const pattern = (formula, row, col) =>
    formula.replace(
      /("[^"]*")|(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(])/g,
      (all, text, fixedCol, letters, fixedRow, number) => {
        if (text) return all;
        const at = common.g_oCellAddressUtils.colstrToColnum(letters);
        return `[${fixedCol ? letters : at - col}|${fixedRow ? number : number - row}]`;
      },
    );

  return {
    /** What is in cells, row by row, without the empty ones.
        @returns [{ row, cells: [{ col, text, formula?, pattern?, number? }] }], counted
        from 1. `number` is there for numbers, `isDate` for those that show as one. */
    look(name, range) {
      const sheet = find.sheet(name);
      const { r1, c1, r2, c2 } = find.box(sheet, range);
      const rows = [];
      sheet.getRange3(r1, c1, r2, c2)._foreachNoEmpty((cell) => {
        const text = cell.getValue();
        if (text === "" || text == null) return;
        const [row, col] = [cell.nRow + 1, cell.nCol + 1];
        if (rows.at(-1)?.row !== row) rows.push({ row, cells: [] });
        const said = { col, text };
        if (cell.isFormula()) {
          said.formula = `=${cell.getFormula()}`;
          said.pattern = pattern(said.formula, row, col);
        }
        if (cell.getType() === types.Number) {
          said.number = cell.getNumberValue();
          said.isDate = Boolean(cell.getNumFormat()?.isDateTimeFormat());
        }
        rows.at(-1).cells.push(said);
      });
      return rows;
    },

    hasNumbers(name, range) {
      const sheet = find.sheet(name);
      const { r1, c1, r2, c2 } = find.box(sheet, range);
      // The first one ends the walk.
      const found = sheet
        .getRange3(r1, c1, r2, c2)
        ._foreachNoEmpty(
          (cell) => cell.getType() === types.Number || undefined,
        );
      return Boolean(found);
    },

    /** The first and last row and column with something in them, from 1, or null. */
    used(name) {
      const sheet = find.sheet(name);
      let box = null;
      sheet
        .getRange3(0, 0, sheet.getRowsCount(), sheet.getColsCount())
        ._foreachNoEmpty((cell) => {
          if (cell.getValueWithoutFormat() === "" && !cell.isFormula()) return;
          const [row, col] = [cell.nRow + 1, cell.nCol + 1];
          box ??= { top: row, bottom: row, left: col, right: col };
          box.bottom = row;
          box.left = Math.min(box.left, col);
          box.right = Math.max(box.right, col);
        });
      return box;
    },

    /** The format of a cell's number, such as "0.00%". */
    formatOf: (name, row, col) =>
      find
        .sheet(name)
        .getRange3(row - 1, col - 1, row - 1, col - 1)
        .getNumFormatStr(),

    /** What a sheet has besides cells. */
    about(name) {
      const sheet = find.sheet(name);
      const { topLeftFrozenCell: frozen } = sheet.getSheetView()?.pane ?? {};
      const hidden = (count, isHidden) => {
        const found = [];
        for (let i = 0; i < count; i++)
          if (isHidden.call(sheet, i)) found.push(i + 1);
        return found;
      };
      return {
        frozenRows: frozen?.getRow0() ?? 0,
        frozenColumns: frozen?.getCol0() ?? 0,
        hiddenRows: hidden(sheet.getRowsCount(), sheet.getRowHidden),
        hiddenColumns: hidden(sheet.getColsCount(), sheet.getColHidden),
        tables: sheet.TableParts.map((table) => ({
          name: table.DisplayName,
          range: table.Ref.getName(),
        })),
        filter: sheet.AutoFilter?.Ref?.getName() ?? null,
        pivots: sheet.pivotTables.map((pivot) => pivot.asc_getName()),
        merged: sheet.mergeManager.getAll().map(({ bbox }) => bbox.getName()),
        rules: Object.keys(sheet.getConditionalFormattingRules() ?? {}).length,
        lists: (sheet.dataValidations?.elems ?? []).map((rule) =>
          rule.ranges.map((range) => range.getName()).join(" "),
        ),
        notes: sheet.aComments.map((note) => ({
          at: new common.CellAddress(note.nRow, note.nCol, 0).getID(),
          text: note.asc_getText(),
        })),
      };
    },

    /** Which cells a chart shows, such as "Plan!$B$2:$B$9".
        @param number from 0, in the order of the published interface */
    sourceOf(name, number) {
      const charts = find
        .sheet(name)
        .Drawings.map(({ graphicObject }) => graphicObject)
        .filter((drawing) => drawing.getAllSeries);
      const series = charts[number]?.getAllSeries() ?? [];
      const from = series.map(({ val, yVal }) => (val ?? yVal)?.numRef?.f);
      return from.filter(Boolean).join(", ") || "no cells";
    },

    /** @param number from 0, in the same order */
    removeChart(name, number) {
      const charts = find
        .sheet(name)
        .Drawings.map(({ graphicObject }) => graphicObject)
        .filter((drawing) => drawing.getAllSeries);
      charts[number].deleteDrawingBase(true);
      charts[number].setBDeleted(true);
    },

    /** The names that people gave to cells. */
    names: () =>
      core.wbModel
        .getDefinedNamesWB(0)
        .filter((one) => !one.Hidden && !one.type)
        .map((one) => ({ name: one.Name, means: one.Ref })),
  };
}
