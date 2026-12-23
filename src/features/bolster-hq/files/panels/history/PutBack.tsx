import type { CellValue, Column } from "../../database/model";
import { databaseActions } from "../../database/store/actions";
import type { HqFile } from "../../types";
import type { CellChange } from "./databaseDeeds";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What the cells of a change said before it, except where they do so already and in
    columns that are gone. */
export function valuesToPutBack(
  changes: CellChange[],
  row: HqFile,
  columns: Column[],
): Record<string, CellValue> {
  const now = (row.props?.values ?? {}) as Record<string, CellValue>;
  return Object.fromEntries(
    changes
      .filter(
        ({ column, from }) =>
          columns.some((c) => c.id === column) && !same(now[column], from),
      )
      .map(({ column, from }) => [column, from]),
  );
}

/** Gives the cells of one change what they said before it. That is a change like any
    other: it shows in the list, and the keys that undo take it back. */
export function PutBack({
  databaseId,
  row,
  changes,
  columns,
}: {
  databaseId: string;
  row: HqFile;
  changes: CellChange[];
  columns: Column[];
}) {
  const values = valuesToPutBack(changes, row, columns);
  if (Object.keys(values).length === 0) return null;
  return (
    <button
      type="button"
      className="b-btn b-btn-ghost px-2 -my-1 text-xs"
      onClick={() =>
        void databaseActions.edit(databaseId, { id: row.id, values })
      }
    >
      Put back
    </button>
  );
}
