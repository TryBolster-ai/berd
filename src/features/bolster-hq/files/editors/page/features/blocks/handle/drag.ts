import type { Editor } from "@tiptap/core";
import { autoScroll } from "../../../../../../lib/autoScroll";
import { newUndoStep } from "../keys/step";
import { isOpenIn } from "../looks/openToggles";
import { type Unit, unitsById } from "../model/units";
import { selectIds } from "../select/chosen";
import { dropUnits } from "./drop";
import { rectOf } from "./find";
import { type Target, targetAt } from "./target";

/* Dragging blocks with the pointer. The browser's own dragging is not used, because the
   desktop app on Windows takes that for itself. */

/** Less is a click with an unsteady hand. */
const FAR_ENOUGH = 4;
/** More blocks than this are not all drawn under the pointer. */
const MOST_DRAWN = 5;

interface DragOptions {
  editor: Editor;
  /** The blocks to drag, asked for once dragging starts. */
  ids: () => string[];
  /** Shows where they would go, or nothing. */
  onTarget: (target: Target | null) => void;
  onEnd: (dragged: boolean) => void;
}

/** A faint copy of the blocks that goes along with the pointer. */
function ghostOf(editor: Editor, units: Unit[]): HTMLElement {
  const ghost = document.createElement("div");
  ghost.className = "b-page b-drag-ghost";
  ghost.setAttribute("aria-hidden", "true");
  for (const { pos } of units.slice(0, MOST_DRAWN)) {
    const el = editor.view.nodeDOM(pos);
    if (!(el instanceof HTMLElement)) continue;
    const list = el.tagName === "LI" ? el.parentElement?.cloneNode() : null;
    const copy = el.cloneNode(true);
    if (list) list.appendChild(copy);
    ghost.appendChild(list ?? copy);
  }
  const width = units[0] && rectOf(editor.view, units[0].pos)?.width;
  ghost.style.width = `${width ?? 300}px`;
  for (const el of ghost.querySelectorAll(".b-chosen"))
    el.classList.remove("b-chosen");
  editor.view.dom.closest(".b-page-scroll")?.appendChild(ghost);
  return ghost;
}

/** Starts when the pointer goes down on a handle. The result gives up on it, for when
    the page closes in the middle. */
export function dragBlocks(
  down: PointerEvent,
  { editor, ids, onTarget, onEnd }: DragOptions,
): () => void {
  let point = { x: down.clientX, y: down.clientY };
  let ghost: HTMLElement | null = null;
  let stopScroll = () => {};
  let target: Target | null = null;
  const wanted = { ids: [] as string[] };

  const look = () => {
    const units = unitsById(editor.state.doc, wanted.ids);
    target =
      units.length === 0
        ? null
        : targetAt(editor.view, units, point, isOpenIn(editor.state));
    onTarget(target);
    ghost?.style.setProperty(
      "transform",
      `translate(${point.x + 10}px, ${point.y + 6}px)`,
    );
  };
  const begin = () => {
    wanted.ids = ids();
    ghost = ghostOf(editor, unitsById(editor.state.doc, wanted.ids));
    document.body.classList.add("b-dragging-blocks");
    stopScroll = autoScroll(() => point, look);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    point = { x: e.clientX, y: e.clientY };
    const far = Math.hypot(point.x - down.clientX, point.y - down.clientY);
    if (!ghost && far < FAR_ENOUGH) return;
    if (!ghost) begin();
    look();
  };
  const end = (dropped: boolean, isCopy = false) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    // What was under the pointer may have moved while others wrote.
    if (ghost && dropped) look();
    stopScroll();
    ghost?.remove();
    document.body.classList.remove("b-dragging-blocks");
    onTarget(null);
    if (ghost && dropped && target) drop(editor, wanted.ids, target, isCopy);
    onEnd(ghost !== null);
  };
  const up = (e: PointerEvent) =>
    e.pointerId === down.pointerId && end(true, e.altKey);
  const cancel = () => end(false);
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    end(false);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  return cancel;
}

function drop(editor: Editor, ids: string[], target: Target, isCopy: boolean) {
  const { state, view } = editor;
  const { tr } = state;
  const units = unitsById(state.doc, ids).sort((a, b) => a.pos - b.pos);
  if (units.length === 0) return;
  selectIds(tr, dropUnits(tr, units, target.place, isCopy));
  newUndoStep(state);
  view.dispatch(tr);
  newUndoStep(state);
  view.focus();
}
