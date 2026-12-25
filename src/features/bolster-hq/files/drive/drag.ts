import { create } from "zustand";
import { type Point, pointerDrag } from "../../lib/pointerDrag";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";
import { canMoveTo, moveFiles } from "./moves";
import { setFoldersOpen } from "./openFolders";
import { type Files, listedIn, shownIn } from "./tree";

/* Dragging files between the list, the path above it and the sidebar.

   "Move to" in the menu does the same without dragging, see lib/pointerDrag.ts.

   A place to drop on says so with data-drop-into, the id of a folder or empty for
   the top. With data-drop-order files can also go before or after it. */

export type DropSpot =
  | {
      kind: "into";
      id: string | null;
      /** In the Drive itself and not in the sidebar. Each opens only its own
          folders when files are held over them. */
      inDrive: boolean;
    }
  | { kind: "before" | "after"; id: string };

interface DragState {
  /** What is being dragged. Empty when nothing is. */
  files: HqFile[];
  point: Point;
  /** Where it would land now, or null where it cannot. Also while files from the
      computer are held over HQ. */
  over: DropSpot | null;
}

const REST: DragState = { files: [], point: { x: 0, y: 0 }, over: null };
export const useDrag = create<DragState>(() => REST);

/** For what a file looks like while something is held over it. */
export const isOver = (
  over: DropSpot | null,
  id: string | null,
  kind: DropSpot["kind"] = "into",
) => over?.kind === kind && over.id === id;

export const isInDrive = (target: Element) =>
  target.closest("[data-file-drop]") !== null;

const canLand = (
  files: Files,
  chosen: HqFile[],
  spot: DropSpot,
  leaves: boolean,
) => {
  if (spot.kind === "into")
    return (
      canMoveTo(files, chosen, spot.id) &&
      (leaves || chosen.some((f) => (f.parentId ?? null) !== spot.id))
    );
  return (
    chosen.every((f) => f.id !== spot.id) &&
    canMoveTo(files, chosen, shownIn(files, spot.id))
  );
};

/** Where something let go at this point would land. In the middle of a line that is
    in it, near its edges before or after it.

    @param leaves they are dragged from somewhere else than their folder, so letting go
      in that folder is a change too */
export function spotAt(
  files: Files,
  chosen: HqFile[],
  x: number,
  y: number,
  leaves = false,
): DropSpot | null {
  const target = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-drop-into]");
  if (!target) return null;
  const id = target.dataset.dropInto || null;
  const into: DropSpot = { kind: "into", id, inDrive: isInDrive(target) };
  const fits = canLand(files, chosen, into, leaves);
  if (id && target.dataset.dropOrder !== undefined) {
    const { top, height } = target.getBoundingClientRect();
    const part = (y - top) / height;
    const edge = fits ? 0.25 : 0.5;
    const kind = part < edge ? "before" : part > 1 - edge ? "after" : null;
    if (kind) {
      const spot: DropSpot = { kind, id };
      // Below an open folder comes the first thing in it.
      const isOpen = target.getAttribute("aria-expanded") === "true";
      if (!(kind === "after" && isOpen) && canLand(files, chosen, spot, leaves))
        return spot;
    }
  }
  return fits ? into : null;
}

function drop(chosen: HqFile[], spot: DropSpot, along?: () => () => void) {
  if (spot.kind === "into") {
    // In the sidebar what was let go on a closed folder seemed to be gone.
    if (spot.id && !spot.inDrive) setFoldersOpen([spot.id], true);
    return moveFiles(chosen, spot.id, undefined, along);
  }
  const { files } = useFiles.getState();
  const parentId = shownIn(files, spot.id);
  if (spot.kind === "before")
    return moveFiles(chosen, parentId, spot.id, along);
  const list = listedIn(files, parentId).filter(
    (f) => !chosen.some((c) => c.id === f.id),
  );
  const next = list[list.findIndex((f) => f.id === spot.id) + 1];
  return moveFiles(chosen, parentId, next?.id ?? null, along);
}

/** A part of HQ beside Files where files can be let go too: the folders of "Stuff". */
export interface OtherPlace {
  /** What letting go here does. Null leaves it to Files. */
  at: (files: HqFile[], point: Point) => (() => void) | null;
  /** The drag is over. */
  end: () => void;
}
let otherPlace: OtherPlace | null = null;

/** @returns takes it away again */
export function alsoDropOn(place: OtherPlace): () => void {
  otherPlace = place;
  return () => {
    if (otherPlace === place) otherPlace = null;
  };
}

/**
 * Call when the pointer goes down on a file. Nothing happens until it moves.
 *
 * @param chosen asked when the drag starts, so that a file that was not selected
 *   can be selected first
 * @param leave for files that are dragged from somewhere else than their folder, as
 *   "Stuff" shows them: takes them away there when they are let go in Files, and gives
 *   what puts them back
 */
export function startDrag(
  down: React.PointerEvent,
  chosen: () => HqFile[],
  leave?: () => () => void,
) {
  let dragged: HqFile[] = [];
  let elsewhere: (() => void) | null = null;
  pointerDrag(down, {
    start(point) {
      dragged = chosen();
      if (dragged.length) useDrag.setState({ files: dragged, point });
      return dragged.length > 0;
    },
    move(point) {
      elsewhere = otherPlace?.at(dragged, point) ?? null;
      const { files } = useFiles.getState();
      useDrag.setState({
        point,
        over: elsewhere
          ? null
          : spotAt(files, dragged, point.x, point.y, leave !== undefined),
      });
    },
    drop() {
      const { over } = useDrag.getState();
      if (elsewhere) elsewhere();
      else if (over) void drop(dragged, over, leave);
    },
    end() {
      useDrag.setState(REST);
      otherPlace?.end();
    },
  });
}
