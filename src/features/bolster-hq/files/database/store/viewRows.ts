import type { HqFile } from "../../types";
import type { RowEdit } from "../api";
import {
  type Column,
  filterRows,
  groupRows,
  type Looking,
  type RowGroup,
  sortRows,
  valueInGroup,
  type Values,
  valuesToFit,
  type View,
  type World,
} from "../model";
import { realId } from "./ids";

/* Which rows a view shows, and what a row made in it starts with. */

export interface Shown {
  rows: HqFile[];
  /** Null when the view has no groups. Those that are hidden are not in it. */
  groups: RowGroup<HqFile>[] | null;
  hiddenGroups: string[];
}

/** A row fits a search when one of its columns on screen has all the words. */
function searchRows(
  rows: HqFile[],
  search: string,
  columns: Column[],
  world: World<HqFile>,
) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return rows;
  return rows.filter((row) => {
    const text = columns
      .map((c) => world.text(row, c))
      .join("\n")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/**
 * @param stay rows that this person just made or is changing. They stay in the view
 *   when they do not fit its filter, instead of vanishing under someone's fingers
 */
export function rowsOf(
  databaseId: string,
  rows: HqFile[],
  view: View,
  world: World<HqFile>,
  about: Looking,
  { search = "", stay }: { search?: string; stay?: ReadonlySet<string> } = {},
): Shown {
  const fits = filterRows(view.filter, world, databaseId, about);
  const staying = new Set([...(stay ?? [])].map(realId));
  const columns = world.databases.get(databaseId)?.columns ?? [];
  const found = searchRows(
    rows.filter((r) => staying.has(r.id) || fits(r)),
    search,
    columns,
    world,
  );
  const sorted = sortRows(found, view.sorts, world, databaseId);
  const all =
    view.group &&
    groupRows(sorted, view.group, world, databaseId, about.weekStart);
  if (!view.group || !all)
    return { rows: sorted, groups: null, hiddenGroups: [] };
  const { hidden, hideEmpty } = view.group;
  const groups = all.filter(
    (g) =>
      !hidden.includes(g.key) &&
      // Nobody needs to see that nothing is without a status.
      (g.rows.length > 0 || (g.key !== "" && !hideEmpty)),
  );
  return {
    rows: groups.flatMap((g) => g.rows),
    groups,
    hiddenGroups: all.map((g) => g.key).filter((k) => hidden.includes(k)),
  };
}

/** What a new row needs so that it shows where it was made. */
export function valuesForNew(
  view: View,
  columns: Column[],
  about: Looking,
  group?: string,
): { title?: string; values: Values } {
  const { title, ...values } = valuesToFit(view.filter, columns, about);
  const by = view.group && columns.find((c) => c.id === view.group?.column);
  if (by && group !== undefined) {
    const value = valueInGroup(
      by,
      group,
      values[by.id],
      undefined,
      view.group?.by,
    );
    if (value !== undefined) values[by.id] = value;
  }
  return { ...(typeof title === "string" && { title }), values };
}

/** Whether people decide the order themselves, by dragging. */
export const isByHand = (view: View) => view.sorts.length === 0;

/** Less room than this between two rows is none: halves of halves come to an end. */
const LEAST_ROOM = 1e-6;

/**
 * Makes room between two rows. Rows keep their order in the database when a filter
 * hides some, so the place is next to a row that is there and not a number in a list.
 *
 * @param before the row they go in front of, or null for the end
 * @returns a position for each of `count`, and the rows that have to make way
 */
export function placesBefore(
  rows: HqFile[],
  before: string | null,
  count = 1,
): { places: number[]; moved: RowEdit[] } {
  const found = before ? rows.findIndex((r) => r.id === realId(before)) : -1;
  const at = found < 0 ? rows.length : found;
  const next = rows[at]?.position;
  const from = rows[at - 1]?.position ?? (next === undefined ? 0 : next - 1);
  const room = next === undefined ? 1 : (next - from) / (count + 1);
  const isTight = room < LEAST_ROOM;
  const places = Array.from(
    { length: count },
    (_, i) => from + (i + 1) * (isTight ? 1 : room),
  );
  const moved: RowEdit[] = [];
  let last = from + count;
  if (isTight)
    for (const row of rows.slice(at)) {
      if (row.position > last) break;
      last += 1;
      moved.push({ id: row.id, position: last });
    }
  return { places, moved };
}
