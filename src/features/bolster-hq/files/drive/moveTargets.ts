import type { HqFile } from "../types";
import { canMoveTo } from "./moves";
import { byName, type Files, isListed, listedIn, parentsOf } from "./tree";

export interface MoveTarget {
  /** Null for the top. */
  folder: HqFile | null;
  depth: number;
  /** Null when there is nothing to open. */
  open: boolean | null;
  /** Shown but not to be chosen, such as the folder it is in now. */
  allowed: boolean;
  /** Where it is, in search results. */
  path: string;
}

const MOST = 200;

/** Folders, and pages too when it is pages that move. */
const isTarget = (file: HqFile, moving: HqFile[]) =>
  file.kind === "folder" ||
  (file.kind === "page" && moving.every((f) => f.kind === "page"));

/** The lines of the "Move to" dialog: the tree as far as it is open, or everything
    with the words in its name. */
export function moveTargets(
  files: Files,
  moving: HqFile[],
  open: ReadonlySet<string>,
  search: string,
): MoveTarget[] {
  const allowed = (id: string | null) =>
    canMoveTo(files, moving, id) && moving.some((f) => f.parentId !== id);
  const words = search.trim().toLowerCase();
  if (words)
    return Object.values(files)
      .filter(
        (f) =>
          isTarget(f, moving) &&
          isListed(files, f) &&
          f.title.toLowerCase().includes(words) &&
          allowed(f.id),
      )
      .sort(byName)
      .slice(0, MOST)
      .map((folder) => ({
        folder,
        depth: 0,
        open: null,
        allowed: true,
        path: parentsOf(files, folder)
          .map((p) => p.title)
          .join(" › "),
      }));
  const rows: MoveTarget[] = [
    { folder: null, depth: 0, open: null, allowed: allowed(null), path: "" },
  ];
  const add = (id: string | null, depth: number) => {
    for (const folder of listedIn(files, id).filter((f) =>
      isTarget(f, moving),
    )) {
      // What is being moved cannot go inside itself.
      if (moving.some((f) => f.id === folder.id)) continue;
      const holds = listedIn(files, folder.id).some((f) => isTarget(f, moving));
      const isOpen = open.has(folder.id);
      rows.push({
        folder,
        depth,
        open: holds ? isOpen : null,
        allowed: allowed(folder.id),
        path: "",
      });
      if (holds && isOpen) add(folder.id, depth + 1);
    }
  };
  add(null, 1);
  return rows;
}
