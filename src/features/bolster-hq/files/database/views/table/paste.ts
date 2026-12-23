import type { HqFile } from "../../../types";
import type { NewRow, RowEdit } from "../../api";
import {
  type CellValue,
  type Change,
  type Column,
  type Find,
  hasOptions,
  isComputed,
  TITLE,
  type Values,
  wrongValue,
} from "../../model";
import { createReader } from "../../store/reader";
import type { Copied } from "./clipboard";
import type { Box } from "./range";

/* What pasting would do. Worked out here and carried out as one step, so that one
   Command+Z takes all of it back. */

export interface PastePlan {
  /** Options that are not there yet. */
  changes: Change[];
  edits: RowEdit[];
  /** For what goes on below the last row. */
  made: NewRow[];
  /** Cells that could not take what was meant for them. */
  refused: number;
}

/**
 * @param rows all rows on screen
 * @param columns all columns on screen
 * @param at the selected cells. When what was copied fits in them several times, it
 *   fills them, as in every spreadsheet
 */
export function planPaste(
  copied: Copied,
  {
    rows,
    columns,
    at,
    find,
  }: {
    rows: HqFile[];
    columns: Column[];
    at: Box;
    find: Find;
  },
): PastePlan {
  const high = copied.text.length;
  const wide = Math.max(...copied.text.map((r) => r.length));
  const times = (room: number, size: number) =>
    room > size && room % size === 0 ? room : size;
  const height = times(at.bottom - at.top + 1, high);
  const width = times(at.right - at.left + 1, wide);

  const plan: PastePlan = { changes: [], edits: [], made: [], refused: 0 };
  const reader = createReader(columns, find);
  plan.changes = reader.changes;

  /** One cell. Undefined when it cannot take it. */
  const valueFor = (column: Column, y: number, x: number) => {
    const [cy, cx] = [y % high, x % wide];
    const { exact } = copied;
    const source = exact?.columns[cx];
    if (exact && source) {
      const value = exact.cells[cy]?.[cx] ?? null;
      const isSame =
        source.id === column.id ||
        (source.type === column.type &&
          !hasOptions(column) &&
          column.type !== "relation");
      if (isSame && !wrongValue(column, value)) return value;
    }
    return reader.read(column.id, copied.text[cy]?.[cx] ?? "");
  };

  for (let y = 0; y < height; y += 1) {
    const values: Values = {};
    let title: string | undefined;
    for (let x = 0; x < width; x += 1) {
      const column = columns[at.left + x];
      if (!column || isComputed(column)) continue;
      const value = valueFor(column, y, x);
      if (value === undefined) plan.refused += 1;
      else if (column.id === TITLE) title = String(value ?? "");
      else values[column.id] = value as CellValue;
    }
    const change: NewRow = {
      ...(title !== undefined && { title }),
      ...(Object.keys(values).length > 0 && { values }),
    };
    const row = rows[at.top + y];
    if (!row) plan.made.push(change);
    else if (Object.keys(change).length > 0)
      plan.edits.push({ id: row.id, ...change });
  }
  return plan;
}

/**
 * Fills cells with what is above them: a drag of the corner, or Command+D.
 *
 * @param from the rows to repeat
 * @param to the rows to fill
 */
export function planFill(
  from: HqFile[],
  to: HqFile[],
  columns: Column[],
  read: (row: HqFile, column: Column) => CellValue,
): RowEdit[] {
  if (from.length === 0) return [];
  return to.map((row, i) => {
    const source = from[i % from.length];
    const values: Values = {};
    const edit: RowEdit = { id: row.id };
    for (const column of columns) {
      if (isComputed(column)) continue;
      if (column.id === TITLE) edit.title = source.title;
      else values[column.id] = read(source, column);
    }
    return Object.keys(values).length ? { ...edit, values } : edit;
  });
}

/** Edits that empty cells. */
export function planClear(rows: HqFile[], columns: Column[]): RowEdit[] {
  const own = columns.filter((c) => !isComputed(c));
  const values = Object.fromEntries(
    own.filter((c) => c.id !== TITLE).map((c) => [c.id, null]),
  );
  const hasTitle = own.some((c) => c.id === TITLE);
  if (own.length === 0) return [];
  return rows.map((row) => ({
    id: row.id,
    ...(hasTitle && { title: "" }),
    ...(Object.keys(values).length && { values }),
  }));
}
