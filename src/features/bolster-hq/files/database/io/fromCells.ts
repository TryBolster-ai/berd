import type { NewRow } from "../api";
import {
  applyChange,
  type DatabaseProps,
  startingProps,
  TITLE,
} from "../model";
import { today } from "../store/clock";
import { finder } from "../store/find";
import { planFor, readPlan } from "./importPlan";

/** A new database for a table of text whose first row names the columns. The first
    column names the rows. */
export function newRowsOf(cells: string[][]): {
  props: DatabaseProps;
  rows: NewRow[];
} {
  const start = startingProps();
  // Only what the table had, and nothing to start with.
  const bare = start.columns
    .filter((c) => c.id !== TITLE)
    .reduce<DatabaseProps>(
      (props, c) => applyChange(props, { do: "column.remove", id: c.id }),
      start,
    );
  const plan = planFor(cells, []);
  const { changes, rows } = readPlan(plan, [], finder(null, today()));
  const name = plan.columns.find((c) => c.target === TITLE)?.name;
  const props = [
    ...(name
      ? [{ do: "column.change", id: TITLE, set: { name } } as const]
      : []),
    ...changes,
  ].reduce<DatabaseProps>(applyChange, { ...bare, removed: [] });
  return { props, rows };
}
