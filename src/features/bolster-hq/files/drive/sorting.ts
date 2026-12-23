import type { HqFile } from "../types";
import { byName } from "./tree";

/** Which date a list shows. Most show when files changed, but in the trash and among
    the last ones opened another date is what people look for. */
export type Moment = "changed" | "opened" | "trashed";
export const MOMENT_NAMES: Record<Moment, string> = {
  changed: "Changed",
  opened: "Opened",
  trashed: "Deleted",
};

export type Column = "title" | Moment | "owner" | "size";
export interface Sort {
  by: Column;
  down: boolean;
}

/** Names from A, everything else from the newest or largest. */
export const firstSort = (by: Column): Sort => ({
  by,
  down: by !== "title" && by !== "owner",
});

/** Clicking a column that is already chosen turns it round. */
export const nextSort = (now: Sort, by: Column): Sort =>
  now.by === by ? { by, down: !now.down } : firstSort(by);

/** Folders come first whatever the order, as people know from their computer. */
export function sortFiles(
  files: HqFile[],
  { by, down }: Sort,
  nameOf: (personId: string) => string,
): HqFile[] {
  const compare: Record<Column, (a: HqFile, b: HqFile) => number> = {
    title: byName,
    changed: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
    opened: (a, b) => (a.openedAt ?? "").localeCompare(b.openedAt ?? ""),
    trashed: (a, b) => (a.trashedAt ?? "").localeCompare(b.trashedAt ?? ""),
    owner: (a, b) => nameOf(a.ownerId).localeCompare(nameOf(b.ownerId)),
    size: (a, b) => a.size - b.size,
  };
  const turn = down ? -1 : 1;
  const isFolder = (f: HqFile) => Number(f.kind === "folder");
  return [...files].sort(
    (a, b) =>
      isFolder(b) - isFolder(a) || compare[by](a, b) * turn || byName(a, b),
  );
}
