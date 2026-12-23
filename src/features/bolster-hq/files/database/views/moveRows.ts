import { tell } from "../../drive/tell";
import type { HqFile } from "../../types";
import type { RowEdit } from "../api";
import { valueInGroup, type Values } from "../model";
import { databaseActions } from "../store/actions";
import { mineActions, viewKey } from "../store/mine";
import { isByHand, placesBefore } from "../store/viewRows";
import type { ViewHere } from "../ViewContext";

/** Where a dragged row or card lands. */
export interface RowSpot {
  /** The group it lands in, when the view has groups. */
  group?: string;
  /** The row it lands in front of. At the end without. */
  before: string | null;
}

/**
 * Moves rows to another place, and in another group they take its value.
 *
 * In a sorted view there is no place to choose, only a group.
 *
 * @param from the group they were dragged out of, because a row with two tags is in two
 */
export function moveRows(
  here: ViewHere,
  rows: HqFile[],
  { group, before }: RowSpot,
  from?: string,
) {
  const { view, databaseId, database } = here;
  const { columns } = database.props;
  const by = columns.find((c) => c.id === view.group?.column);
  const changesGroup = by && group !== undefined && group !== from;
  const canPlace = isByHand(view);
  if (!canPlace && !changesGroup) {
    tell("This view is sorted, so rows cannot be moved by hand", {
      action: {
        label: "Stop sorting",
        onClick: () =>
          mineActions.draft(viewKey(databaseId, view.id), { sorts: [] }),
      },
    });
    return;
  }
  const others = database.rows.filter((r) => !rows.includes(r));
  const { places, moved } = placesBefore(
    others,
    before ?? nextAfterGroup(here, others, group),
    rows.length,
  );
  const edits = rows.map((row, i): RowEdit => {
    const values: Values = {};
    if (changesGroup) {
      const now = here.world.value(row, by) as Values[string];
      const next = valueInGroup(by, group, now, from, view.group?.by);
      if (next !== undefined) values[by.id] = next;
    }
    return {
      id: row.id,
      ...(canPlace && { position: places[i] }),
      ...(Object.keys(values).length > 0 && { values }),
    };
  });
  void databaseActions.edit(databaseId, ...edits, ...(canPlace ? moved : []));
}

/** The end of a group is not the end of the database: it is behind the last row of the
    group, and in front of whatever comes next. */
function nextAfterGroup(here: ViewHere, others: HqFile[], group?: string) {
  const shown =
    group === undefined
      ? here.rows
      : (here.groups?.find((g) => g.key === group)?.rows ?? []);
  const last = shown.filter((r) => others.includes(r)).at(-1);
  if (!last) return null;
  return others[others.indexOf(last) + 1]?.id ?? null;
}
