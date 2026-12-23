import type { ColumnDeed } from "../../database/api";
import { TYPES } from "../../database/ui/icons";
import {
  type CellValue,
  cleanValue,
  type Column,
  type Names,
  valueText,
} from "../../database/model";
import { listOf } from "../people";
import { momentOf } from "../when";
import { type Counts, howMuch } from "./goBackWords";

/* What people changed in a database, in words. The server keeps what cells held, and
   the words are found here, so a tag that got another name since has that name, and a
   row that is not for this person has none. */

export interface CellChange {
  column: string;
  from: CellValue;
  to: CellValue;
}

export interface DatabaseWords {
  /** Also those that someone removed. */
  columns: Column[];
  names: Names;
}

/** A paste into a wide table changes many cells of a row. */
const MOST_NAMED = 4;
const LONGEST = 80;

const cut = (text: string) =>
  text.length > LONGEST ? `${text.slice(0, LONGEST).trimEnd()}…` : text;

/** Null when it held something that this column can no longer show. */
function wordsOf(column: Column, value: CellValue, names: Names) {
  if (value === null) return "";
  const readable = cleanValue(column, value);
  return (readable !== null && valueText(column, readable, names)) || null;
}

function cellDeed(change: CellChange, { columns, names }: DatabaseWords) {
  const column = columns.find((c) => c.id === change.column);
  if (!column) return "a column that is gone";
  const [from, to] = [change.from, change.to].map((value) =>
    wordsOf(column, value, names),
  );
  if (to === "")
    return from ? `${column.name} from “${cut(from)}” to nothing` : column.name;
  if (to === null) return column.name;
  return `${column.name} ${from ? `from “${cut(from)}” ` : ""}to “${cut(to)}”`;
}

/** @param row the name of the row, unless it is the open file itself */
export function cellsDeed(
  changes: CellChange[],
  row: string | null,
  data?: DatabaseWords,
) {
  if (!data) return `changed ${row ?? "it"}`;
  const deeds = changes
    .slice(0, MOST_NAMED)
    .map((change) => cellDeed(change, data));
  const left = changes.length - deeds.length;
  if (left > 0) deeds.push(`${left} more`);
  return `changed ${row ? `${row}: ` : ""}${listOf(deeds)}`;
}

const columnsNamed = (names: string[]) =>
  `the ${names.length === 1 ? "column" : "columns"} ${listOf(names.map((n) => `“${n}”`))}`;

export function columnsDeed(changes: ColumnDeed[]) {
  const names = (did: "added" | "removed") =>
    changes.flatMap((c) => (c.did === did ? [c.name] : []));
  const deeds = (["added", "removed"] as const)
    .filter((did) => names(did).length > 0)
    .map((did) => `${did} ${columnsNamed(names(did))}`);
  for (const c of changes) {
    if (c.did === "renamed")
      deeds.push(`renamed the column “${c.from}” to “${c.to}”`);
    if (c.did === "type") {
      const [from, to] = [c.from, c.to].map((t) => TYPES[t].name.toLowerCase());
      deeds.push(`turned “${c.name}” from ${from} into ${to}`);
    }
  }
  return listOf(deeds);
}

/** What going back did to one row. */
export interface RowPutBack {
  before: string;
  cells: CellChange[];
  title?: { from: string; to: string };
  /** Only when it came back, or went. */
  isThere?: boolean;
}

/** On the page of a row, where only that row matters. */
export function rowPutBackDeed(
  { before, cells, title, isThere }: RowPutBack,
  data?: DatabaseWords,
) {
  const deeds = [
    ...(isThere === undefined
      ? []
      : [isThere ? "brought this back" : "took this out again"]),
    ...(title ? [`renamed it to “${title.to || "Untitled"}”`] : []),
    ...(cells.length > 0 ? [cellsDeed(cells, null, data)] : []),
  ];
  const all = `put the database back to how it was ${momentOf(before)}`;
  return deeds.length > 0 ? `${all}, which ${listOf(deeds)}` : all;
}

/** In the history of the database, where it is one thing that happened. */
export const putBackDeed = (detail: Counts & { before: string }) =>
  `put everything back to how it was ${momentOf(detail.before)}: ${howMuch(detail)}`;
