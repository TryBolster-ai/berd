import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../../../../components/FaIcon";
import { pull } from "../../../../../database/ui/pull";
import { deleteLines, insertLines, isBlank } from "../model/change";
import { type Axis, countOf, type TableAt, tableById } from "../model/grid";
import { changeTable } from "../step";
import { partsOf } from "./shape";
import type { TableHandles } from "./useHandles";

/** How thick a new row and how wide a new column looks while dragging. */
const STEP = { row: 34, column: 110 };
const MOST = 100;

/** How many empty lines there are at the end. The first one always stays. */
function spare(table: TableAt, axis: Axis): number {
  const count = countOf(table, axis);
  let empty = 0;
  while (
    empty < count - 1 &&
    isBlank(table, { axis, from: count - 1 - empty, to: count - 1 - empty })
  )
    empty += 1;
  return empty;
}

/** Adds a row below or a column at the right. Dragging adds as many as there is room
    for, and dragging back takes away the empty ones at the end. */
export function AddBars({
  editor,
  at,
  onHold,
}: {
  editor: Editor;
  at: TableHandles;
  onHold: (isHeld: boolean) => void;
}) {
  const [held, setHeld] = useState<{ axis: Axis; count: number } | null>(null);
  const { id, shape } = at;

  const add = (axis: Axis, count: number) =>
    changeTable(editor, id, (tr, table) => {
      const last = countOf(table, axis);
      if (count > 0) return insertLines(tr, table, axis, last, count);
      // Someone may have written in one of them in the meantime.
      const less = Math.min(-count, spare(table, axis));
      if (less > 0)
        return deleteLines(tr, table, {
          axis,
          from: last - less,
          to: last - 1,
        });
    });

  const start = (e: React.PointerEvent, axis: Axis) => {
    const table = tableById(editor.state.doc, id);
    if (!table) return;
    const least = -spare(table, axis);
    const countFor = (x: number, y: number) =>
      Math.max(
        least,
        Math.min(MOST, Math.round((axis === "row" ? y : x) / STEP[axis])),
      );
    let count = 0;
    let hasMoved = false;
    setHeld({ axis, count });
    onHold(true);
    pull(e, {
      onMove: (x, y) => {
        hasMoved ||= Math.hypot(x, y) > 6;
        count = hasMoved ? countFor(x, y) : 0;
        setHeld({ axis, count });
      },
      onEnd: (_x, _y, isDone) => {
        if (isDone) add(axis, hasMoved ? count : 1);
        setHeld(null);
        onHold(false);
        const scroller = partsOf(editor, id)?.scroller;
        if (isDone && axis === "column" && scroller)
          scroller.scrollLeft = scroller.scrollWidth;
      },
    });
  };

  const bar = (axis: Axis, style: React.CSSProperties) => (
    <button
      type="button"
      data-table-tool=""
      aria-label={axis === "row" ? "Add a row" : "Add a column"}
      title={
        axis === "row"
          ? "Click to add a row. Drag to add more"
          : "Click to add a column. Drag to add more"
      }
      className={cn(
        "b-table-add",
        `is-${axis}`,
        held?.axis === axis && "is-held",
      )}
      style={style}
      onPointerDown={(e) => start(e, axis)}
      // With the pointer this was done already when it was let go.
      onClick={(e) => e.detail === 0 && add(axis, 1)}
    >
      <FaIcon name="plus" className="h-2.5 w-2.5" />
    </button>
  );
  const { left, right, top, bottom } = shape;
  return (
    <>
      {(shape.isLastRow || held?.axis === "row") &&
        bar("row", { left, top: bottom + 3, width: right - left, height: 15 })}
      {(shape.isLastColumn || held?.axis === "column") &&
        bar("column", {
          left: right + 3,
          top,
          width: 15,
          height: bottom - top,
        })}
      {held && held.count !== 0 && <Reach at={at} {...held} />}
    </>
  );
}

/** Shows how far the table will reach once it is let go. */
function Reach({
  at: { shape },
  axis,
  count,
}: {
  at: TableHandles;
  axis: Axis;
  count: number;
}) {
  const { left, right, top, bottom } = shape;
  const size = Math.abs(count) * STEP[axis];
  const isLess = count < 0;
  const box =
    axis === "row"
      ? {
          left,
          width: right - left,
          top: isLess ? bottom - size : bottom,
          height: size,
        }
      : {
          top,
          height: bottom - top,
          left: isLess ? right - size : right,
          width: size,
        };
  return (
    <div className={cn("b-table-more", isLess && "is-less")} style={box}>
      <span className="absolute right-1 bottom-0.5 text-xs font-medium">
        {count > 0 ? `+${count}` : count}
      </span>
    </div>
  );
}
