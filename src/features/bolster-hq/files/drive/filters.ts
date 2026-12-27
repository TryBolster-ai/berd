import type { FileKind, HqFile } from "../types";

export type Changed = "today" | "week" | "month" | "year";

/** The kind pills above a list, as in Bolster's Drive (release 1010): a few groups people
    look for instead of every kind there is. Search still takes `type:` for one kind. */
export type KindGroup =
  | "docs"
  | "sheets"
  | "slides"
  | "pdfs"
  | "images"
  | "other";
export const KIND_GROUPS: Record<
  KindGroup,
  { name: string; kinds: FileKind[] }
> = {
  docs: { name: "Docs", kinds: ["page", "document", "text"] },
  sheets: { name: "Sheets", kinds: ["sheet", "database"] },
  slides: { name: "Slides", kinds: ["slides"] },
  pdfs: { name: "PDFs", kinds: ["pdf"] },
  images: { name: "Images", kinds: ["image", "video", "audio"] },
  other: { name: "Other", kinds: ["other"] },
};

export interface Filters {
  type: FileKind | null;
  /** One of the kind pills. */
  group: KindGroup | null;
  /** Who owns it or changed it last. */
  person: string | null;
  changed: Changed | null;
}

export const NO_FILTERS: Filters = {
  type: null,
  group: null,
  person: null,
  changed: null,
};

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
  { type, group, person, changed }: Filters,
  now?: Date,
): boolean {
  return (
    (!type || file.kind === type) &&
    (!group || KIND_GROUPS[group].kinds.includes(file.kind)) &&
    (!person || file.ownerId === person || file.updatedBy === person) &&
    (!changed || file.updatedAt >= changedSince(changed, now))
  );
}

export const hasFilters = (f: Filters) =>
  Boolean(f.type || f.group || f.person || f.changed);
