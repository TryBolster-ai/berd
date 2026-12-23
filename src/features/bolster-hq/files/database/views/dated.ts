import type { HqFile } from "../../types";
import {
  type Column,
  type DateValue,
  dayOf,
  daysBetween,
  shiftDate,
} from "../model";
import { saveCell } from "../cells/saveCell";
import type { ViewHere } from "../ViewContext";

/* What the calendar and the timeline share: rows that have a day or a span of days. */

export interface Dated {
  row: HqFile;
  value: DateValue;
  /** The days it is on, the last one included. */
  from: string;
  to: string;
}

/** The column that says when, and whether people can change it. */
export function dateColumn({ view, database, readOnly }: ViewHere) {
  const column = database.props.columns.find((c) => c.id === view.date);
  return column && { column, canMove: !readOnly && column.type === "date" };
}

export function datedRows(rows: HqFile[], column: Column, here: ViewHere) {
  const dated: Dated[] = [];
  const undated: HqFile[] = [];
  for (const row of new Set(rows)) {
    const value = here.world.value(row, column) as DateValue | null;
    if (!value?.start) {
      undated.push(row);
      continue;
    }
    const from = dayOf(value.start);
    const end = value.end ? dayOf(value.end) : from;
    dated.push({ row, value, from, to: end < from ? from : end });
  }
  return { dated, undated };
}

/** Another day for the same thing. What takes three days still does. */
export function moveDays(
  here: ViewHere,
  column: Column,
  { row, value }: Pick<Dated, "row" | "value">,
  days: number,
) {
  if (days !== 0)
    void saveCell(here.databaseId, row, column, shiftDate(value, days));
}

/** Pulls one end to another day. It never goes past the other one. */
export function setEnds(
  here: ViewHere,
  column: Column,
  { row, value, from, to }: Dated,
  next: { from?: string; to?: string },
) {
  const start = next.from && next.from > to ? to : (next.from ?? from);
  const end = next.to && next.to < from ? from : (next.to ?? to);
  if (start === from && end === to) return;
  const shifted = (text: string, day: string) =>
    shiftDate({ start: text }, daysBetween(dayOf(text), day)).start;
  void saveCell(here.databaseId, row, column, {
    start: shifted(value.start, start),
    ...(end !== start || value.end
      ? { end: shifted(value.end ?? value.start, end) }
      : {}),
  });
}
