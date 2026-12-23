import type { Editor } from "@tiptap/core";
import { useRef } from "react";
import { FaIcon } from "../../../../../../components/FaIcon";
import {
  type Landing,
  landingIn,
  startDrag,
} from "../../../../../database/ui/drag";
import { moveLines } from "../model/change";
import {
  type Axis,
  countOf,
  selectedLines,
  selectLines,
  tableById,
} from "../model/grid";
import { andShow, changeTable } from "../step";
import { partsOf } from "./shape";
import type { TableHandles } from "./useHandles";

/** Selects the lines a handle is for: its own, or all that are selected when it is one
    of them. Everyone sees that way what the menu is about. */
function take(editor: Editor, id: string, axis: Axis, line: number) {
  const { state, view } = editor;
  const now = selectedLines(editor.state, id, axis);
  const isOneOfThem = now && line >= now.from && line <= now.to;
  const lines = isOneOfThem ? now : { axis, from: line, to: line };
  const table = tableById(state.doc, id);
  if (table && line < countOf(table, axis))
    view.dispatch(state.tr.setSelection(selectLines(state.doc, table, lines)));
}

/** The handles of the row and the column. A click opens the menu, and dragging moves
    the row or column. */
export function LineHandles({
  editor,
  at,
  open,
  onOpen,
  onDrag,
}: {
  editor: Editor;
  at: TableHandles;
  /** Which of the two has its menu open. */
  open: Axis | null;
  onOpen: (axis: Axis, button: HTMLElement) => void;
  /** Which of the two is being dragged. */
  onDrag: (axis: Axis | null) => void;
}) {
  const wasOpen = useRef<Axis | null>(null);
  const { id, spot, shape } = at;

  const drag = (e: React.PointerEvent<HTMLElement>, axis: Axis) => {
    // The press that closes the menu does not open it again.
    wasOpen.current = open;
    const parts = partsOf(editor, id);
    const row = parts?.table.rows[axis === "row" ? spot.row : 0];
    const look = axis === "row" ? row : row?.cells[spot.column];
    if (!parts || !look) return;
    startDrag<number>(e, {
      look,
      onStart: () => {
        take(editor, id, axis, spot[axis]);
        onDrag(axis);
      },
      onEnd: () => onDrag(null),
      landing: (x, y) =>
        landing(
          axis === "row"
            ? [...parts.table.rows]
            : [...(parts.table.rows[0]?.cells ?? [])],
          axis,
          axis === "row" ? y : x,
          parts.table,
        ),
      onDrop: (before) => {
        // What was selected at the start, which others may have moved since.
        const moved = selectedLines(editor.state, id, axis);
        if (!moved) return;
        const by =
          before > moved.to
            ? before - moved.to - 1
            : before < moved.from
              ? before - moved.from
              : 0;
        changeTable(
          editor,
          id,
          andShow((tr, table) => moveLines(tr, table, moved, before), id, {
            axis,
            from: moved.from + by,
            to: moved.to + by,
          }),
        );
        editor.view.focus();
      },
    });
  };

  const handle = (axis: Axis, style: React.CSSProperties) => (
    <button
      type="button"
      data-table-tool=""
      aria-label={
        axis === "row" ? `Row ${spot.row + 1}` : `Column ${spot.column + 1}`
      }
      aria-haspopup="dialog"
      aria-expanded={open === axis}
      className={`b-table-handle is-${axis}`}
      style={style}
      onPointerDown={(e) => drag(e, axis)}
      // The selection stays in the page.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        if (wasOpen.current === axis && e.detail > 0) return;
        take(editor, id, axis, spot[axis]);
        onOpen(axis, e.currentTarget);
      }}
    >
      <FaIcon name="gripVertical" className="h-2.5 w-2.5" />
    </button>
  );
  return (
    <>
      {shape.columnAt !== null &&
        handle("column", { left: shape.columnAt, top: shape.top })}
      {handle("row", { left: shape.left, top: shape.rowAt })}
    </>
  );
}

/** The line between two rows or columns, as long as the table is. */
function landing(
  items: HTMLElement[],
  axis: Axis,
  at: number,
  table: HTMLElement,
): Landing<number> | null {
  const found = landingIn(items, axis === "row" ? "y" : "x", at);
  if (!found?.mark) return null;
  const all = table.getBoundingClientRect();
  const seen = table.parentElement?.getBoundingClientRect() ?? all;
  const mark =
    axis === "row"
      ? {
          ...found.mark,
          left: Math.max(all.left, seen.left),
          width:
            Math.min(all.right, seen.right) - Math.max(all.left, seen.left),
        }
      : { ...found.mark, top: all.top, height: all.height };
  return {
    spot: found.spot ? items.indexOf(found.spot) : items.length,
    mark,
  };
}
