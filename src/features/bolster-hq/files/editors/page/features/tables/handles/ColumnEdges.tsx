import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { pull } from "../../../../../database/ui/pull";
import { hasHover } from "../../blocks/ui";
import { setWidths } from "../model/change";
import { columnsOf } from "../model/grid";
import { changeTable } from "../step";
import { NARROWEST_BY_HAND, viewOf } from "../view/TableView";
import { partsOf } from "./shape";
import type { TableHandles } from "./useHandles";

/** The right edge of each column. Dragging it makes the column wider, and a double
    click lets all columns share the page again. */
export function ColumnEdges({
  editor,
  at: { id, spot, shape },
  onHold,
}: {
  editor: Editor;
  at: TableHandles;
  onHold: (isHeld: boolean) => void;
}) {
  const [held, setHeld] = useState<number | null>(null);

  const start = (e: React.PointerEvent, column: number) => {
    const parts = partsOf(editor, id);
    const view = viewOf(parts?.el ?? null);
    if (!parts || !view) return;
    /* All columns get the width they have now. If the others went on sharing what is
       left, dragging one edge would move all of them. */
    const before = [...parts.table.rows[0].cells].map((cell) =>
      Math.round(cell.getBoundingClientRect().width),
    );
    const after = (x: number) =>
      before.map((width, i) =>
        i === column
          ? Math.max(NARROWEST_BY_HAND, Math.round(width + x))
          : width,
      );
    let hasMoved = false;
    setHeld(column);
    onHold(true);
    pull(e, {
      onMove: (x) => {
        hasMoved ||= Math.abs(x) > 2;
        if (hasMoved) view.tryWidths(after(x));
      },
      onEnd: (x, _y, isDone) => {
        view.tryWidths(null);
        if (isDone && hasMoved)
          changeTable(editor, id, (tr, table) => {
            const widths = after(x);
            // Not when someone added or removed a column in the meantime, or each
            // width would go to its neighbour.
            if (columnsOf(table) === widths.length)
              return setWidths(tr, table, widths);
          });
        setHeld(null);
        onHold(false);
      },
    });
  };

  return shape.edges
    .filter(({ column }) => hasHover() || column === spot.column)
    .map(({ column, at }) => (
      <div
        key={column}
        aria-hidden="true"
        className={cn("b-table-edge", held === column && "is-held")}
        style={{ left: at, top: shape.top, height: shape.bottom - shape.top }}
        onPointerDown={(e) => start(e, column)}
        onDoubleClick={() =>
          changeTable(editor, id, (tr, table) =>
            setWidths(tr, table, Array(columnsOf(table)).fill(null)),
          )
        }
      />
    ));
}
