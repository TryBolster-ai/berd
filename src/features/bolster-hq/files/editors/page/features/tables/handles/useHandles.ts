import type { Editor } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { useEffect, useRef, useState } from "react";
import { hasHover } from "../../blocks/ui";
import { type Axis, chosenArea, selectedLines, type Spot } from "../model/grid";
import { partsOf, type Shape, shapeOf } from "./shape";

export interface TableHandles {
  id: string;
  spot: Spot;
  shape: Shape;
}

type At = Pick<TableHandles, "id" | "spot">;

/** The same place among the lines that are selected now. */
function withLines(at: At, state: EditorState, axis: Axis): At | null {
  const lines = selectedLines(state, at.id, axis);
  if (!lines) return null;
  const line = Math.min(Math.max(at.spot[axis], lines.from), lines.to);
  return { ...at, spot: { ...at.spot, [axis]: line } };
}

/** What stands around a table counts as the table, so that the pointer can reach it. */
const AROUND = 26;

/**
 * Which cell has the handles, and where it is: the one under the mouse, or without a
 * mouse the one with the caret.
 *
 * @param isHeld a menu is open or something is dragged, and the handles stay. They
 *   still move along when others write above.
 * @param about the handle this is about, when its menu is open or it is dragged. Its
 *   row or column is selected then, and the handle stays with it when others add or
 *   delete some before it. When it is not selected any more, the handles go, because
 *   what was opened for it would be about another one.
 */
export function useHandles(
  editor: Editor,
  isHeld: boolean,
  about: Axis | null,
): TableHandles | null {
  const [now, setNow] = useState<TableHandles | null>(null);
  const at = useRef<At | null>(null);

  useEffect(() => {
    const page = editor.view.dom.closest<HTMLElement>(".b-page-scroll");
    if (!page) return;
    let frame = 0;

    const draw = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      if (about && at.current)
        at.current = withLines(at.current, editor.state, about);
      const cell = at.current;
      const shape = cell && shapeOf(editor, cell.id, cell.spot);
      const next = cell && shape ? { ...cell, shape } : null;
      setNow((before) =>
        JSON.stringify(before) === JSON.stringify(next) ? before : next,
      );
    };
    const soon = () => {
      frame ||= requestAnimationFrame(draw);
    };
    const show = (next: typeof at.current) => {
      at.current = next;
      soon();
    };

    const isNear = (id: string, x: number, y: number) => {
      const box = partsOf(editor, id)?.scroller.getBoundingClientRect();
      return Boolean(
        box &&
          x > box.left - AROUND &&
          x < box.right + AROUND &&
          y > box.top - AROUND &&
          y < box.bottom + AROUND,
      );
    };
    const onMove = (e: PointerEvent) => {
      if (isHeld || e.pointerType !== "mouse" || e.buttons) return;
      const target = e.target as Element;
      if (target.closest("[data-table-tool]")) return;
      const cell = target.closest<HTMLTableCellElement>("td, th");
      const id = cell?.closest<HTMLElement>(".b-table")?.dataset.blockid;
      if (cell && id && editor.view.dom.contains(cell))
        show({
          id,
          spot: {
            row: (cell.parentElement as HTMLTableRowElement).rowIndex,
            column: cell.cellIndex,
          },
        });
      else if (at.current && !isNear(at.current.id, e.clientX, e.clientY))
        show(null);
    };
    const onLeave = (e: PointerEvent) => {
      if (!isHeld && e.pointerType === "mouse") show(null);
    };
    /** Without a mouse, or after typing, the caret says which cell it is about. */
    const atCaret = () => {
      if (!isHeld && !hasHover()) {
        const area = editor.isFocused ? chosenArea(editor.state) : null;
        at.current = area && {
          id: area.table.node.attrs.blockId,
          spot: { row: area.rows.from, column: area.columns.from },
        };
      }
      soon();
    };
    const onKey = () => !isHeld && hasHover() && show(null);

    page.addEventListener("pointermove", onMove);
    page.addEventListener("pointerleave", onLeave);
    // Also of the box of a wide table, whose scrolling does not bubble.
    page.addEventListener("scroll", soon, { capture: true, passive: true });
    editor.view.dom.addEventListener("keydown", onKey);
    editor.on("transaction", atCaret);
    editor.on("focus", atCaret);
    const size = new ResizeObserver(soon);
    size.observe(editor.view.dom);
    return () => {
      cancelAnimationFrame(frame);
      page.removeEventListener("pointermove", onMove);
      page.removeEventListener("pointerleave", onLeave);
      page.removeEventListener("scroll", soon, { capture: true });
      editor.off("transaction", atCaret);
      editor.off("focus", atCaret);
      size.disconnect();
      if (!editor.isDestroyed)
        editor.view.dom.removeEventListener("keydown", onKey);
    };
  }, [editor, isHeld, about]);

  return now;
}
