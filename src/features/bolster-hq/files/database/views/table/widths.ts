import type { Column, ColumnType, View } from "../../model";

const WIDTHS: Partial<Record<ColumnType, number>> = {
  title: 280,
  number: 120,
  checkbox: 100,
  date: 160,
  select: 150,
  status: 150,
  multi: 200,
  person: 170,
  text: 220,
  link: 200,
  email: 200,
  counter: 110,
};
const OTHERS = 170;

/** What people can make a column at least. */
export const NARROWEST = 60;

export const widthOf = (view: View, column: Column) =>
  view.columns[column.id]?.width ?? WIDTHS[column.type] ?? OTHERS;

/* Cells take their width from the table, so that pulling the edge of a column moves
   thousands of cells without React. */
export const widthVar = (column: string) => `--w-${column}`;
export const cellWidth = (column: string) => ({
  width: `var(${widthVar(column)})`,
});
/** The name stays in sight while the rest moves sideways, so on a narrow screen it takes
    less than half of it. The width people gave it is for wider ones. */
export const shownWidth = ({ type }: Column, width: number) =>
  type === "title" ? `min(${width}px, var(--db-name-most))` : `${width}px`;
export const allWidths = (view: View, columns: Column[]) =>
  Object.fromEntries(
    columns.map((c) => [widthVar(c.id), shownWidth(c, widthOf(view, c))]),
  ) as React.CSSProperties;
