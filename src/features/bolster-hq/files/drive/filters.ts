import type { FileKind, HqFile } from "../types";

export type Changed = "today" | "week" | "month" | "year";

export interface Filters {
  type: FileKind | null;
  /** Who owns it or changed it last. */
  person: string | null;
  changed: Changed | null;
}

export const NO_FILTERS: Filters = { type: null, person: null, changed: null };

export const CHANGED_NAMES: Record<Changed, string> = {
  today: "Today",
  week: "Last 7 days",
  month: "Last 30 days",
  year: "This year",
};

/** The first moment that counts, on the clock of the person looking. */
export function changedSince(changed: Changed, now = new Date()): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (changed === "week") start.setDate(start.getDate() - 7);
  if (changed === "month") start.setDate(start.getDate() - 30);
  if (changed === "year") start.setMonth(0, 1);
  return start.toISOString();
}

export function fitsFilters(
  file: HqFile,
  { type, person, changed }: Filters,
  now?: Date,
): boolean {
  return (
    (!type || file.kind === type) &&
    (!person || file.ownerId === person || file.updatedBy === person) &&
    (!changed || file.updatedAt >= changedSince(changed, now))
  );
}

export const hasFilters = (f: Filters) =>
  Boolean(f.type || f.person || f.changed);
