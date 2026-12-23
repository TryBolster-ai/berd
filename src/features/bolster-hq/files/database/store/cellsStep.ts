import type { HqFile } from "../../types";
import type { RowEdit } from "../api";
import {
  type CellValue,
  cleanTitle,
  cleanValue,
  type Column,
  type Values,
  wrongValue,
} from "../model";
import { realId, realValues } from "./ids";
import { sendEdits } from "./send";
import { type Database, databaseNow, worldNow } from "./snapshot";
import type { Step } from "./undo";

/* Changes to cells, as a step that can be taken back. See steps.ts. */

/** What a cell holds now. The links of a column that belongs to another database are
    kept in the rows there. */
const cellNow = (databaseId: string, row: HqFile, column?: Column) => {
  if (!column) return null;
  return column.mirrorOf
    ? (worldNow(databaseId)?.value(row, column) as CellValue)
    : ((row.props?.values as Values | undefined)?.[column.id] ?? null);
};

/** Rows that a cell links to and this person may not see. Nobody takes away what they do
    not know of, so these stay when the cell changes. */
function unseenLinks(databaseId: string, row: HqFile, column: Column) {
  const kept = cellNow(databaseId, row, column);
  if (column.type !== "relation" || column.mirrorOf || !Array.isArray(kept))
    return [];
  const seen = worldNow(databaseId)?.rowsById(column.databaseId ?? "");
  return kept.filter((id) => !seen?.has(id));
}

/** The same people, rows or tags in another order are the same. */
const plain = (value: unknown) =>
  JSON.stringify(Array.isArray(value) ? value.toSorted() : (value ?? null));
export const same = (a: unknown, b: unknown) => plain(a) === plain(b);

const OF_ROW = ["title", "icon", "position"] as const;

/**
 * Changes to cells.
 *
 * @param columns as they are with what else is in the same step, such as new options
 */
export function cellsStep(
  { file, rows, templates }: Database,
  edits: RowEdit[],
  columns: Column[],
): Step {
  const columnBy = (id: string) => columns.find((c) => c.id === id);
  const before = new Map([...rows, ...templates].map((r) => [r.id, r]));

  /** A value as the server keeps it, or it would look later as if someone else had
      changed the cell. What does not fit is left to the server, which says why. */
  const asKept = (row: HqFile | undefined, id: string, value: CellValue) => {
    const column = columnBy(id);
    if (!column || wrongValue(column, value)) return value;
    const unseen = row ? unseenLinks(file.id, row, column) : [];
    return cleanValue(
      column,
      unseen.length ? [...unseen, ...((value as string[]) ?? [])] : value,
    );
  };
  const kept = edits.map(
    (edit): RowEdit => ({
      ...edit,
      ...(edit.title !== undefined && { title: cleanTitle(edit.title) }),
      ...(edit.values && {
        values: Object.fromEntries(
          Object.entries(edit.values).map(([id, value]) => [
            id,
            asKept(before.get(realId(edit.id)), id, value),
          ]),
        ),
      }),
    }),
  );
  const old = kept.map((edit): RowEdit => {
    const row = before.get(realId(edit.id));
    // Someone deleted it, which the server will say.
    if (!row) return edit;
    return {
      id: edit.id,
      ...Object.fromEntries(
        OF_ROW.filter((k) => k in edit).map((k) => [k, row[k]]),
      ),
      ...(edit.values && {
        values: Object.fromEntries(
          Object.keys(edit.values).map((id) => [
            id,
            cellNow(file.id, row, columnBy(id)),
          ]),
        ),
      }),
    };
  });

  /** Goes from one to the other in every cell that is still as it was left. */
  const go = (from: RowEdit[], to: RowEdit[]) => {
    const now = databaseNow(file.id);
    const byId = new Map(
      [...(now?.rows ?? []), ...(now?.templates ?? [])].map((r) => [r.id, r]),
    );
    const ready = to.flatMap((edit, i): RowEdit[] => {
      const row = byId.get(realId(edit.id));
      if (!row) return [];
      const left = realValues(from[i].values ?? {});
      const own = OF_ROW.filter((k) => k in edit && same(row[k], from[i][k]));
      const values = Object.entries(edit.values ?? {}).filter(([id]) =>
        same(cellNow(file.id, row, columnBy(id)), left[id]),
      );
      if (own.length + values.length === 0) return [];
      return [
        {
          id: edit.id,
          ...Object.fromEntries(own.map((k) => [k, edit[k]])),
          ...(values.length > 0 && { values: Object.fromEntries(values) }),
        },
      ];
    });
    return ready.length ? sendEdits(file.id, ready) : null;
  };

  let isDone = false;
  return {
    redo: () => {
      if (isDone) return go(old, kept);
      isDone = true;
      return sendEdits(file.id, kept);
    },
    undo: () => go(kept, old),
  };
}
