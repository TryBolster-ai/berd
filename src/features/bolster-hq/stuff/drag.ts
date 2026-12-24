import { create } from "zustand";
import { canMoveTo } from "../files/drive/moves";
import type { HqFile } from "../files/types";
import { useFiles } from "../files/useFiles";
import type { Point } from "../lib/pointerDrag";
import {
  FILES,
  holds,
  isHome,
  isWithin,
  type StuffTree,
  type Thing,
} from "./tree";

/* Where something dragged over "Stuff" would land. Files are dragged by Files itself,
   see files/drive/drag.ts, which asks here first: on the edge of a line of Stuff they
   get a place in Stuff, and on a folder of Files and everywhere in Files they really
   move there.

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
  // In Files they are where they really are, which only Files can change.
  if (files && (id === FILES || around === FILES)) return null;
  const fits = (container: string | null) =>
    ids.every((i) => !isWithin(tree, container, i));

  // A folder of Files under the pointer, that these files can really move to.
  const fileId = id.startsWith("file:") ? id.slice("file:".length) : null;
  const isForFiles =
    files !== null &&
    fileId !== null &&
    canMoveTo(useFiles.getState().files, files, fileId);
  const isHolder = holds(id);

  if (
    (line.dataset.stuffOrder !== undefined || isInOwnOrder(ids, id)) &&
    !ids.includes(id) &&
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
  const container = isHolder ? id : around;
  if (!container || !fits(container)) return null;
  const isThere = (i: string) =>
    tree.parentOf.get(i) === container &&
    (isHome(tree, i, container) ? !tree.places.has(i) : true);
  return ids.every(isThere) ? null : { kind: "into", id: container };
}

/** Channels have an order of their own, the same with and without Stuff. */
export const isInOwnOrder = (ids: string[], id: string) =>
  id.startsWith("channel:") && ids.every((i) => i.startsWith("channel:"));
