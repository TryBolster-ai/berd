import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { isOpenIn } from "../looks/openToggles";
import { lineOf, type Unit, unitAround, unitById } from "../model/units";
import { hasHover } from "../ui";
import { leftEdge, rectOf, unitAtPoint } from "./find";

/** Where the handle is: beside the first line of a block. Inside the page's own box. */
export interface HandleAt {
  id: string;
  left: number;
  /** The middle of the first line. */
  top: number;
}

const sheetOf = (editor: Editor) =>
  editor.view.dom.closest<HTMLElement>(".b-page-scroll");

/** Where the handle of a block belongs, or null when the block is not there. */
export function handleAt(editor: Editor, unit: Unit): HandleAt | null {
  const { view } = editor;
  const box = view.dom.parentElement?.getBoundingClientRect();
  const rect = rectOf(view, unit.pos);
  const id = unit.node.attrs.blockId;
  if (!box || !rect || !id) return null;
  const line = lineOf(unit);
  let middle = rect.top + Math.min(rect.height / 2, 16);
  if (line) {
    try {
      const { top, bottom } = view.coordsAtPos(line.pos + 1);
      middle = (top + bottom) / 2;
    } catch {
      // Not drawn yet. The top of the block is near enough.
    }
  }
  return { id, left: leftEdge(unit, rect) - box.left, top: middle - box.top };
}

/** Keeps the handle beside the block under the mouse, and out of the way while someone
    types. */
export function useHandle(editor: Editor, isHeld: boolean): HandleAt | null {
  const [at, setAt] = useState<HandleAt | null>(null);

  useEffect(() => {
    const area = sheetOf(editor);
    if (!area || isHeld) return;
    let frame = 0;
    let last: { x: number; y: number } | null = null;
    const hide = () => {
      last = null;
      setAt(null);
    };
    const show = (unit: Unit | null) => {
      const next = unit && editor.isEditable ? handleAt(editor, unit) : null;
      setAt((now) =>
        now?.id === next?.id &&
        now?.top === next?.top &&
        now?.left === next?.left
          ? now
          : next,
      );
    };
    const look = () => {
      frame = 0;
      if (editor.isDestroyed || !last) return;
      const { top, bottom } = editor.view.dom.getBoundingClientRect();
      if (last.y < top - 4 || last.y > bottom + 4) return show(null);
      show(unitAtPoint(editor.view, last, isOpenIn(editor.state)));
    };
    const soon = () => {
      frame ||= requestAnimationFrame(look);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      const target = e.target as Element;
      // Over the handle itself it stays where it is.
      if (target.closest("[data-block-handle]")) return;
      // It would cover the line that columns are resized with.
      if (target.closest(".b-column-line")) return hide();
      last = { x: e.clientX, y: e.clientY };
      soon();
    };
    // A finger leaves with every tap, also with the one on the handle.
    const onLeave = (e: PointerEvent) => e.pointerType === "mouse" && hide();
    // Without a mouse the block with the caret has the handle.
    const atCaret = () => {
      if (hasHover() || editor.isDestroyed) return;
      show(editor.isFocused ? unitAround(editor.state.selection.$from) : null);
    };
    const onBlur = ({ event }: { event: FocusEvent }) => {
      // A finger on the handle takes the focus before it counts as a press.
      const to = event.relatedTarget as Element | null;
      if (!to?.closest("[data-block-handle]")) atCaret();
    };
    // Others write above, and the block moves away from under its handle.
    const onChange = () => (last ? soon() : atCaret());
    area.addEventListener("pointermove", onMove);
    area.addEventListener("pointerleave", onLeave);
    area.addEventListener("scroll", soon, { passive: true });
    editor.view.dom.addEventListener("keydown", hide);
    editor.on("transaction", onChange);
    editor.on("focus", atCaret);
    editor.on("blur", onBlur);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener("pointermove", onMove);
      area.removeEventListener("pointerleave", onLeave);
      area.removeEventListener("scroll", soon);
      editor.off("transaction", onChange);
      editor.off("focus", atCaret);
      editor.off("blur", onBlur);
      if (!editor.isDestroyed)
        editor.view.dom.removeEventListener("keydown", hide);
    };
  }, [editor, isHeld]);

  return at;
}

/** The block of a handle, wherever it is by now. */
export const unitOf = (editor: Editor, id: string) =>
  unitById(editor.state.doc, id);
