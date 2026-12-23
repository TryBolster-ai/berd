/* Filters, see grid.js. The published interface only knows the filter of a sheet. On the
   cells of a table, which has its own, it does nothing and does not say so. */

/** @param frame the window that the editor runs in
    @param find `sheet` and `box` for names
    @param on does something on a sheet as if it were open, see grid.js */
export function createFilters({ frame, find, on }) {
  const { Asc: names } = frame;
  const { c_oAscCustomAutoFilter: compare, c_oAscAutoFilterTypes: kinds } =
    names;

  /** @returns how a filter says ">=100", or null when it is only a value */
  const condition = (text) => {
    const [, sign, value] = /^(>=|<=|<>|>|<|=)\s*(.+)$/.exec(text) ?? [];
    if (!sign) return null;
    const one = new names.CustomFilter();
    one.asc_setVal(value);
    one.asc_setOperator(
      {
        ">": compare.isGreaterThan,
        ">=": compare.isGreaterThanOrEqualTo,
        "<": compare.isLessThan,
        "<=": compare.isLessThanOrEqualTo,
        "=": compare.equals,
        "<>": compare.doesNotEqual,
      }[sign],
    );
    return one;
  };

  return {
    /** Shows only some rows.
        @param range with the headings. In a table, the filter is the one of the table
        @param column its place in the range from 0, or null for only the little arrows
        @param wanted what cells may show, or one or two conditions that all count
        @returns which of the values are not in the column */
    filter(name, range, column, wanted) {
      const sheet = find.sheet(name);
      const box = find.box(sheet, range);
      const table = sheet.TableParts.findIndex(({ Ref }) =>
        Ref.intersection(box),
      );
      if (table < 0) {
        const now = sheet.AutoFilter?.Ref;
        if (now && !now.isEqual(box)) sheet.autoFilters.deleteAutoFilter(now);
        if (!sheet.AutoFilter) sheet.autoFilters.addAutoFilter(null, box);
      }
      if (column === null) return [];
      const { Ref } = table < 0 ? sheet.AutoFilter : sheet.TableParts[table];
      return on(sheet, (view) => {
        const options = sheet.autoFilters.getAutoFiltersOptions(sheet, {
          id: table < 0 ? null : table,
          colId: box.c1 + column - Ref.c1,
        });
        const chosen = new names.AutoFilterObj();
        const conditions = wanted.map(condition);
        let missing = [];
        if (conditions.length <= 2 && conditions.every(Boolean)) {
          const all = new names.CustomFilters();
          all.asc_setCustomFilters(conditions);
          all.asc_setAnd(true);
          chosen.asc_setFilter(all);
          chosen.asc_setType(kinds.CustomFilters);
        } else {
          const values = options.asc_getValues();
          const shown = new Set(values.map((value) => value.asc_getText()));
          for (const value of values)
            value.asc_setVisible(wanted.includes(value.asc_getText()));
          missing = wanted.filter((text) => !shown.has(text));
          chosen.asc_setType(kinds.Filters);
        }
        options.asc_setFilterObj(chosen);
        view.applyAutoFilter(options);
        return missing;
      });
    },

    /** Shows every row again, also in tables. Those keep their arrows. */
    showAll(name) {
      const sheet = find.sheet(name);
      if (sheet.AutoFilter)
        sheet.autoFilters.deleteAutoFilter(sheet.AutoFilter.Ref);
      for (const { Ref, DisplayName, AutoFilter } of sheet.TableParts)
        for (const { ColId } of [...(AutoFilter?.FilterColumns ?? [])]) {
          const at = Ref.c1 + ColId;
          const heading = new names.Range(at, Ref.r1, at, Ref.r1).getName();
          sheet.autoFilters.clearFilterColumn(heading, DisplayName);
        }
      on(sheet, (view) =>
        view._onUpdateFormatTable(
          sheet.AutoFilter?.Ref ?? find.box(sheet, "A1"),
        ),
      );
    },
  };
}
