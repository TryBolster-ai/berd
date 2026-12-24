import { create } from "zustand";
import { canMoveTo } from "../files/drive/moves";
import type { HqFile } from "../files/types";
import type { Point } from "../lib/pointerDrag";
import {
  containersOf,
  FILES,
  filesFolder,
  fileOf,
  holds,
  isFileId,
  isFolder,
  isHome,
  isSection,
  isWithin,
  type StuffTree,
  type Thing,
} from "./tree";

/* Where something dragged over "Stuff" would land. Everything goes in every folder,
   those of Files too, which once took only files.

   Files are dragged by Files itself, see files/drive/drag.ts, which asks here first: on
   the edge of a line of Stuff they get a place in Stuff, and on a folder of Files and
   everywhere in Files they really move there. For that, other lines that are in a folder
   of Files say with data-drop-into which one, see `filesFolderAt`.

   Each line says what it is with data-stuff, what is around it with data-stuff-in, and
   with data-stuff-order that something can go before and after it. */

export interface StuffSpot {
  kind: "into" | "before" | "after";
  /** The line it is at. */
  id: string;
}

interface StuffDrag {
  /** What is dragged, when that is not a file. */
  thing: Thing | null;
  point: Point;
  over: StuffSpot | null;
}

export const AT_REST: StuffDrag = {
  thing: null,
  point: { x: 0, y: 0 },
  over: null,
};
export const useStuffDrag = create<StuffDrag>(() => AT_REST);

/**
 * @param files what is dragged when that is files. Null for one other thing
 * @returns null where it cannot go, or where files are for Files to take
 */
export function spotAt(
  tree: StuffTree,
  ids: string[],
  files: HqFile[] | null,
  { x, y }: Point,
): StuffSpot | null {
  const line = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-stuff]");
  const id = line?.dataset.stuff;
  if (!line || !id) return null;
  const around = line.dataset.stuffIn || null;
  const isInFiles = around !== null && (around === FILES || isFileId(around));
  const isOurs = isFolder(id) || isSection(id);
  // In Files they are where they really are, which only Files can change. A folder that
  // was made here takes them wherever it is itself.
  if (files && (id === FILES || (isInFiles && !isOurs))) return null;
  const fits = (container: string | null) =>
    ids.every((i) => !isWithin(tree, container, i));

  // A folder of Files under the pointer, that these files can really move to.
  const file = fileOf(tree.files, id);
  const isForFiles =
    files !== null &&
    file !== undefined &&
    canMoveTo(tree.files, files, file.id);
  // Files that cannot move there go beside it.
  const isHolder = holds(tree, id) && !(files && file);

  if (
    (line.dataset.stuffOrder !== undefined || isInOwnOrder(ids, id)) &&
    !ids.includes(id) &&
    !(files && isInFiles) &&
    fits(around)
  ) {
    const { top, height } = line.getBoundingClientRect();
    const part = (y - top) / height;
    const edge = isHolder || isForFiles ? 0.25 : 0.5;
    if (part < edge) return { kind: "before", id };
    // Below an open folder comes the first thing in it.
    const isOpen = line.querySelector("[aria-expanded=true]") !== null;
    if (part > 1 - edge && !isOpen) return { kind: "after", id };
  }
  if (isForFiles) return null;
  const container = isHolder ? id : holderOf(tree, around);
  if (!container || !fits(container)) return null;
  if (files && isFileId(container)) return null;
  const isThere = (i: string) =>
    tree.parentOf.get(i) === container &&
    (isHome(tree, i, container) ? !tree.places.has(i) : true);
  return ids.every(isThere) ? null : { kind: "into", id: container };
}

/** The first thing around that others can be put in: a page in a page is in a folder. */
const holderOf = (tree: StuffTree, id: string | null) =>
  id && [id, ...containersOf(tree, id)].find((up) => holds(tree, up));

/** Where files go that are let go on something else than a file, as data-drop-into has
    it: the folder of Files that it is in, empty for their top. Undefined where that is
    not in Files, and for what files are put in here. */
export function filesFolderAt(
  tree: StuffTree,
  id: string,
  around: string | null,
) {
  if (id === FILES) return "";
  if (isFolder(id) || isSection(id)) return undefined;
  return around === FILES ? "" : filesFolder(tree.files, around)?.id;
}

/** Channels have an order of their own, the same with and without Stuff. */
export const isInOwnOrder = (ids: string[], id: string) =>
  id.startsWith("channel:") && ids.every((i) => i.startsWith("channel:"));
