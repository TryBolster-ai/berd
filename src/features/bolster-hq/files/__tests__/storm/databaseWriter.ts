import type { CellValue, Column } from "../../database/model";
import type { Browser } from "./browser";
import type { Chance } from "./chance";

/** What everyone did in a database, to look for it at the end. */
export interface Deeds {
  /** Names of rows and of columns that were added. */
  rows: Set<string>;
  columns: Set<string>;
  /** Names of rows that someone threw away. */
  thrownAway: Set<string>;
  /** What each person wrote last in a cell of their own column, by the name of the row. */
  own: Map<string, CellValue>;
}
export const newDeeds = (): Deeds => ({
  rows: new Set(),
  columns: new Set(),
  thrownAway: new Set(),
  own: new Map(),
});

let made = 0;
const next = () => {
  made += 1;
  return made;
};

/** Someone who fills in a database, in a column of their own and in one for everyone. */
export function fillIn(
  { person, databaseActions: does, databaseNow, unsaved }: Browser,
  id: string,
  deeds: Deeds,
  { random, from }: Chance,
) {
  const rows = () => databaseNow(id)?.rows ?? [];
  const addRow = () => {
    const title = `row ${person} ${next()}`;
    deeds.rows.add(title);
    does.addRows(id, [{ title, values: { shared: title } }]);
  };
  const edit = () => {
    const row = from(rows());
    if (!row) return;
    const value = `${person} ${next()}`;
    if (random() < 0.3)
      return void does.edit(id, { id: row.id, values: { shared: value } });
    deeds.own.set(`${row.title}/${person}`, value);
    void does.edit(id, { id: row.id, values: { [person]: value } });
  };
  const linkRows = () => {
    const [row, other] = [from(rows()), from(rows())];
    if (row && other)
      void does.edit(id, { id: row.id, values: { links: [other.id] } });
  };
  const throwAway = () => {
    const row = from(rows());
    if (!row || rows().length < 8) return;
    deeds.thrownAway.add(row.title);
    does.trash(id, [row.id]);
  };
  const addColumn = () => {
    const name = `column ${person} ${next()}`;
    deeds.columns.add(name);
    const column: Column = { id: `c${next()}`, name, type: "text" };
    void does.change(id, { do: "column.add", column });
  };

  return {
    act() {
      const what = random();
      if (what < 0.2) addRow();
      else if (what < 0.85) edit();
      else if (what < 0.93) linkRows();
      else if (what < 0.97) throwAway();
      else addColumn();
    },
    unsaved,
    /** What is on this person's screen. */
    seen: () =>
      databaseNow(id) && {
        columns: databaseNow(id)?.props.columns,
        rows: rows().map((r) => ({
          id: r.id,
          title: r.title,
          values: r.props?.values,
        })),
      },
  };
}
