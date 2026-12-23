import type { HqFile } from "../../types";
import type { ViewHere } from "../ViewContext";
import { moveRows } from "./moveRows";

/* Moving rows with Option and an arrow, for whoever does not drag. */

/**
 * The row that `ids` go in front of when they move one place up or down.
 *
 * @returns null for the end, and undefined when they are there already
 */
export function stepIn(
  list: Pick<HqFile, "id">[],
  ids: string[],
  by: -1 | 1,
): string | null | undefined {
  const places = ids
    .map((id) => list.findIndex((r) => r.id === id))
    .filter((at) => at >= 0);
  if (places.length === 0) return undefined;
  const to = by < 0 ? Math.min(...places) - 1 : Math.max(...places) + 2;
  if (to < 0 || to > list.length) return undefined;
  return list[to]?.id ?? null;
}

/** One place up or down in the view, or in their group when it has groups. */
export function stepRows(
  here: ViewHere,
  rows: HqFile[],
  by: -1 | 1,
  group?: string,
) {
  const around = here.groups?.find((g) => g.key === group)?.rows ?? here.rows;
  const before = stepIn(
    around,
    rows.map((r) => r.id),
    by,
  );
  if (before !== undefined) moveRows(here, rows, { group, before }, group);
}

/** Into the group beside this one, as high up as it was. */
export function stepToGroup(
  here: ViewHere,
  row: HqFile,
  by: -1 | 1,
  from: string,
) {
  const groups = here.groups ?? [];
  const at = groups.findIndex((g) => g.key === from);
  const next = groups[at + by];
  if (at < 0 || !next) return;
  const height = groups[at].rows.findIndex((r) => r.id === row.id);
  moveRows(
    here,
    [row],
    { group: next.key, before: next.rows[height]?.id ?? null },
    from,
  );
  return next.key;
}
