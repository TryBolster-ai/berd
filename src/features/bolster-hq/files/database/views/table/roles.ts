import type { Sort } from "../../model";

/* What the parts of a table are to a screen reader. Not a table element, because only
   the rows on screen are drawn. Cells never have the focus: it stays on the table, which
   says with aria-activedescendant which cell is selected. Rows and columns are counted
   from 1, and the names of the columns are row 1. */

export const isRow = (at?: number, picked?: boolean) => ({
  role: "row",
  "aria-rowindex": at,
  "aria-selected": picked,
});
export const isCell = (column?: number, selected?: boolean) => ({
  role: "gridcell",
  "aria-colindex": column,
  "aria-selected": selected,
});
export const isHead = (column?: number, sort?: Sort) => ({
  role: "columnheader",
  "aria-colindex": column,
  "aria-sort": sort
    ? sort.down
      ? ("descending" as const)
      : ("ascending" as const)
    : undefined,
});
export const isCheck = (on: boolean) => ({
  role: "checkbox",
  "aria-checked": on,
});
