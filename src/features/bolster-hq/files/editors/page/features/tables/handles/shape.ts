import type { Editor } from "@tiptap/core";
import { blockEl } from "../../inline/common/blocks";
import type { Spot } from "../model/grid";

/** Where a table and one of its cells are on the screen, inside the page's own box. */
export interface Shape {
  /** The part of the table that can be seen. A wide one scrolls sideways. */
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** The middle of the row and of the column. Null for a column out of sight. */
  rowAt: number;
  columnAt: number | null;
  /** The right edge of each column that can be seen. */
  edges: { column: number; at: number }[];
  isLastRow: boolean;
  isLastColumn: boolean;
}

/** The elements of a table, or null when it is not on the page any more. */
export function partsOf(editor: Editor, id: string) {
  const el = blockEl(editor, id);
  const table = el?.querySelector("table");
  const scroller = table?.parentElement;
  return el && table && scroller ? { el, table, scroller } : null;
}

export function shapeOf(editor: Editor, id: string, spot: Spot): Shape | null {
  const box = editor.view.dom.parentElement?.getBoundingClientRect();
  const parts = partsOf(editor, id);
  const row = parts?.table.rows[spot.row];
  const cell = row?.cells[spot.column];
  if (!box || !parts || !row || !cell) return null;
  const { table, scroller } = parts;
  const all = table.getBoundingClientRect();
  const seen = scroller.getBoundingClientRect();
  const left = Math.max(all.left, seen.left);
  const right = Math.min(all.right, seen.right);
  const isSeen = (x: number) => x >= left - 1 && x <= right + 1;
  const { top, height } = row.getBoundingClientRect();
  const own = cell.getBoundingClientRect();
  // Of a column that is half in sight, the middle of what can be seen.
  const from = Math.max(own.left, left);
  const to = Math.min(own.right, right);
  return {
    left: left - box.left,
    right: right - box.left,
    top: all.top - box.top,
    bottom: all.bottom - box.top,
    rowAt: top + height / 2 - box.top,
    columnAt: to - from > 12 ? (from + to) / 2 - box.left : null,
    edges: [...(table.rows[0]?.cells ?? [])].flatMap((c, column) => {
      const at = c.getBoundingClientRect().right;
      return isSeen(at) ? [{ column, at: at - box.left }] : [];
    }),
    isLastRow: spot.row === table.rows.length - 1,
    isLastColumn: spot.column === row.cells.length - 1 && isSeen(all.right),
  };
}
