import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { autoScroll } from "../../../../../../lib/autoScroll";
import { ownRect } from "../handle/find";
import { writeBelow } from "../keys/arrows";
import { isOpenIn } from "../looks/openToggles";
import { allUnits, isColumns, type Unit } from "../model/units";
import { BlockSelection } from "./BlockSelection";

/* Pressing in the empty space around the text: dragging from there draws a box that
   selects whole blocks, and a click goes to the nearest line. */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const FAR_ENOUGH = 5;
/** What has its own use for a press, though it is not in the text. */
const TAKEN =
  "button, input, textarea, a, .b-popup, .b-floating, [data-block-handle], [role=dialog]";

interface Spot {
  unit: Unit;
  rect: DOMRect;
}

/** Where each block's own line is, measured from the top of what scrolls. */
function measure(editor: Editor, area: HTMLElement): Spot[] {
  const by = area.scrollTop;
  return allUnits(editor.state.doc, isOpenIn(editor.state)).flatMap((unit) => {
    const rect = isColumns(unit.node) ? null : ownRect(editor.view, unit);
    if (!rect) return [];
    const { left, top, width, height } = rect;
    return [{ unit, rect: new DOMRect(left, top + by, width, height) }];
  });
}

const crosses = (a: Box, b: DOMRect) =>
  a.left < b.right &&
  a.left + a.width > b.left &&
  a.top < b.bottom &&
  a.top + a.height > b.top;

/** A click beside the text puts the caret at that end of the line, and one below the
    last block goes on writing there. */
function clickBeside(editor: Editor, x: number, y: number) {
  const { view } = editor;
  const text = view.dom.getBoundingClientRect();
  if (y > text.bottom) {
    writeBelow(view.state, view.dispatch, view);
    view.focus();
    return;
  }
  if (y < text.top) return;
  const left = Math.min(Math.max(x, text.left + 2), text.right - 2);
  const found = view.posAtCoords({ left, top: y });
  if (!found) return;
  editor.chain().setTextSelection(found.pos).focus().run();
}

/** The box that is being drawn, in window coordinates, or null. */
export function useBox(editor: Editor): Box | null {
  const [box, setBox] = useState<Box | null>(null);

  useEffect(() => {
    const area = editor.view.dom.closest<HTMLElement>(".b-page-scroll");
    if (!area) return;
    let stop = () => {};

    const onDown = (down: PointerEvent) => {
      const target = down.target as Element;
      if (down.button !== 0 || !editor.isEditable) return;
      if (editor.view.dom.contains(target) || target.closest(TAKEN)) return;
      // The bar for scrolling is part of the area too.
      if (down.clientX > area.getBoundingClientRect().left + area.clientWidth)
        return;
      const isMouse = down.pointerType === "mouse";
      // The browser would start to select text from here.
      if (isMouse) down.preventDefault();
      const from = { x: down.clientX, y: down.clientY + area.scrollTop };
      let point = { x: down.clientX, y: down.clientY };
      let spots: Spot[] | null = null;
      let stopScroll = () => {};

      const draw = () => {
        if (!spots) return;
        const y = point.y + area.scrollTop;
        const drawn = {
          left: Math.min(from.x, point.x),
          top: Math.min(from.y, y),
          width: Math.abs(from.x - point.x),
          height: Math.abs(from.y - y),
        };
        setBox({ ...drawn, top: drawn.top - area.scrollTop });
        const hit = spots.filter((s) => crosses(drawn, s.rect));
        const { state, view } = editor;
        const next = BlockSelection.of(
          state.doc,
          hit.map((s) => s.unit.pos),
        );
        if (next && !next.eq(state.selection))
          view.dispatch(state.tr.setSelection(next));
      };
      const move = (e: PointerEvent) => {
        point = { x: e.clientX, y: e.clientY };
        const far = Math.hypot(point.x - down.clientX, point.y - down.clientY);
        if (!isMouse || (!spots && far < FAR_ENOUGH)) return;
        if (!spots) {
          spots = measure(editor, area);
          stopScroll = autoScroll(() => point, draw);
        }
        draw();
      };
      const up = (e: PointerEvent) => {
        stop();
        if (e.type === "pointercancel") return;
        if (spots) editor.view.focus();
        else clickBeside(editor, e.clientX, e.clientY);
      };
      // Positions are of before someone else's change.
      const measureAgain = () => {
        if (spots) spots = measure(editor, area);
      };
      stop = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        editor.off("update", measureAgain);
        stopScroll();
        setBox(null);
        stop = () => {};
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      editor.on("update", measureAgain);
    };
    area.addEventListener("pointerdown", onDown);
    return () => {
      stop();
      area.removeEventListener("pointerdown", onDown);
    };
  }, [editor]);

  return box;
}
