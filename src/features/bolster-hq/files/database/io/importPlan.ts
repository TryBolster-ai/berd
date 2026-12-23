import type { NewRow } from "../api";
import {
  type Change,
  type Column,
  type ColumnType,
  type Find,
  isComputed,
  newId,
  planImport,
  readCsv,
  TITLE,
  type Values,
} from "../model";
import { createReader } from "../store/reader";

/* Reading a table from a file: what each of its columns becomes, and then the rows. */

/** Where a column of the file goes: a column that is there, by its id, a new one of a
    type, such as "new:date", or nowhere. */
export type Target = string;
export const LEAVE_OUT = "";
const NEW = "new:";
export const newTarget = (type: ColumnType): Target => `${NEW}${type}`;
export const newTypeOf = (target: Target) =>
  target.startsWith(NEW) ? (target.slice(NEW.length) as ColumnType) : null;

export interface FileColumn {
  name: string;
  /** The first thing in it, to recognise it by. */
  example: string;
  target: Target;
  /** What a new column is told besides its type. */
  format?: string;
}
export interface ImportPlan {
  columns: FileColumn[];
  body: string[][];
  dayFirst?: boolean;
}

/** Types that text can be read into, for a new column. */
export const NEW_TYPES: ColumnType[] = [
  "text",
  "number",
  "select",
  "multi",
  "status",
  "date",
  "person",
  "checkbox",
  "link",
  "email",
  "phone",
];

/** Columns with a name that is there already go into that one. The first column names
    the rows, unless another one says it does. */
export const startPlan = (text: string, columns: Column[]) =>
  planFor(readCsv(text), columns);

/** The same for cells that were read already. The first row names the columns. */
export function planFor(cells: string[][], columns: Column[]): ImportPlan {
  const { columns: found, body } = planImport(cells);
  const taken = new Set<string>();
  const sameName = found.map(({ name }) => {
    const match = columns.find(
      (c) =>
        c.name.toLowerCase() === name.toLowerCase() &&
        !isComputed(c) &&
        !taken.has(c.id),
    );
    if (match) taken.add(match.id);
    return match?.id;
  });
  const naming = taken.has(TITLE) ? -1 : sameName.findIndex((id) => !id);
  return {
    body,
    dayFirst: found.find((c) => c.dayFirst !== undefined)?.dayFirst,
    columns: found.map((c, i) => ({
      name: c.name,
      example: body.find((r) => r[i]?.trim())?.[i] ?? "",
      format: c.format,
      target:
        sameName[i] ??
        (i === naming
          ? TITLE
          : newTarget(c.type === "title" ? "text" : c.type)),
    })),
  };
}

/** What has to be saved: new columns and options, and the rows. */
export function readPlan(plan: ImportPlan, columns: Column[], find: Find) {
  const made: Column[] = [];
  const ids = plan.columns.map(({ target, name, format }) => {
    const type = newTypeOf(target);
    if (!type) return target;
    const column: Column = {
      id: newId(),
      name,
      type,
      ...(type === "number" && format && { format }),
      ...(["select", "multi", "status"].includes(type) && { options: [] }),
    };
    made.push(column);
    return column.id;
  });
  const reader = createReader([...columns, ...made], {
    ...find,
    dayFirst: plan.dayFirst,
  });
  let refused = 0;
  const rows = plan.body.map((cells): NewRow => {
    const values: Values = {};
    let title = "";
    ids.forEach((id, i) => {
      const text = cells[i] ?? "";
      if (id === LEAVE_OUT || !text.trim()) return;
      if (id === TITLE) {
        title = text.trim();
        return;
      }
      const value = reader.read(id, text);
      if (value === undefined) refused += 1;
      else values[id] = value;
    });
    return { title, values };
  });
  const adds = made.map((column): Change => ({ do: "column.add", column }));
  return { changes: [...adds, ...reader.changes], rows, refused };
}
