import { create } from "zustand";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";
import { autoScroll } from "./autoScroll";
import { canMoveTo, moveFiles } from "./moves";
import { type Files, listedIn, shownIn } from "./tree";

/* Dragging files between the list, the path above it and the sidebar.

   Follows the pointer itself and does not use the browser's own drag and drop: the
   Windows app cannot have that and files dropped from the computer at the same
   time. Touch is left alone, because there a finger scrolls. "Move to" in the menu
   does the same without dragging.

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
  point: { x: number; y: number };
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

/** A little movement is still a click. */
const STARTS_AT = 5;

const canLand = (files: Files, chosen: HqFile[], spot: DropSpot) => {
  if (spot.kind === "into")
    return (
      canMoveTo(files, chosen, spot.id) &&
      chosen.some((f) => (f.parentId ?? null) !== spot.id)
    );
  return (
    chosen.every((f) => f.id !== spot.id) &&
    canMoveTo(files, chosen, shownIn(files, spot.id))
  );
};

/** Where something let go at this point would land. In the middle of a line that is
    in it, near its edges before or after it. */
export function spotAt(
  files: Files,
  chosen: HqFile[],
  x: number,
  y: number,
): DropSpot | null {
  const target = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-drop-into]");
  if (!target) return null;
  const id = target.dataset.dropInto || null;
  const into: DropSpot = { kind: "into", id, inDrive: isInDrive(target) };
  const fits = canLand(files, chosen, into);
  if (id && target.dataset.dropOrder !== undefined) {
    const { top, height } = target.getBoundingClientRect();
    const part = (y - top) / height;
    const edge = fits ? 0.25 : 0.5;
    const kind = part < edge ? "before" : part > 1 - edge ? "after" : null;
    if (kind) {
      const spot: DropSpot = { kind, id };
      // Below an open folder comes the first thing in it.
      const isOpen = target.getAttribute("aria-expanded") === "true";
      if (!(kind === "after" && isOpen) && canLand(files, chosen, spot))
        return spot;
    }
  }
  return fits ? into : null;
}

function drop(chosen: HqFile[], spot: DropSpot) {
  if (spot.kind === "into") return moveFiles(chosen, spot.id);
  const { files } = useFiles.getState();
  const parentId = shownIn(files, spot.id);
  if (spot.kind === "before") return moveFiles(chosen, parentId, spot.id);
  const list = listedIn(files, parentId).filter(
    (f) => !chosen.some((c) => c.id === f.id),
  );
  const next = list[list.findIndex((f) => f.id === spot.id) + 1];
  return moveFiles(chosen, parentId, next?.id ?? null);
}

/**
 * Call when the pointer goes down on a file. Nothing happens until it moves.
 *
 * @param chosen asked when the drag starts, so that a file that was not selected
 *   can be selected first
 */
export function startDrag(down: React.PointerEvent, chosen: () => HqFile[]) {
  if (down.button !== 0 || down.pointerType === "touch") return;
  const from = { x: down.clientX, y: down.clientY };
  let stopScroll: (() => void) | null = null;

  const look = () => {
    const { files: dragged, point } = useDrag.getState();
    const over = spotAt(useFiles.getState().files, dragged, point.x, point.y);
    useDrag.setState({ over });
  };
  const move = (e: PointerEvent) => {
    const point = { x: e.clientX, y: e.clientY };
    if (!stopScroll) {
      if (Math.hypot(point.x - from.x, point.y - from.y) < STARTS_AT) return;
      const files = chosen();
      if (files.length === 0) return end();
      useDrag.setState({ files, point });
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      stopScroll = autoScroll(() => useDrag.getState().point, look);
    }
    useDrag.setState({ point });
    look();
  };
  const up = () => {
    const { files, over } = useDrag.getState();
    const dragged = stopScroll !== null;
    end();
    if (!dragged) return;
    ignoreNextClick();
    if (over) void drop(files, over);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !stopScroll) return;
    e.stopPropagation();
    ignoreNextClick();
    end();
  };
  const end = () => {
    stopScroll?.();
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("keydown", key, true);
    useDrag.setState(REST);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", end);
  window.addEventListener("keydown", key, true);
}

/** Letting go of a file is not a click on what is under it. */
function ignoreNextClick() {
  const stop = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  // The browser sends none when it was let go over something else.
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}
