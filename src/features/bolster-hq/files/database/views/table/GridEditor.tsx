import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { tell } from "../../../drive/tell";
import { CellEditor } from "../../cells/CellEditor";
import { saveCell } from "../../cells/saveCell";
import type { CellValue } from "../../model";
import { rowNow } from "../../store/snapshot";
import { activeCell } from "./commands";
import type { Grid } from "./grid";
import { one, step } from "./range";
import { cellId } from "./TableRow";

/** What someone types in, over the cell it belongs to. It is not in the row itself, so
    that a row that is drawn again never takes the letters with it. */
export function GridEditor({ grid, gridId }: { grid: Grid; gridId: string }) {
  const { state, here } = grid;
  const cell = state.editing ? activeCell(grid) : null;
  const id = cell && cellId(gridId, cell.line.key, cell.column.id);
  const rowId = cell?.row.id ?? null;
  const [at, setAt] = useState<Element | null>(null);

  useLayoutEffect(() => {
    if (!id) {
      setAt(null);
      return;
    }
    // A row that was just made is drawn in the next moment.
    const look = () => setAt(document.getElementById(id));
    look();
    const frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [id]);

  const { hold } = here;
  useLayoutEffect(() => {
    if (!rowId) return;
    hold(rowId);
    return () => hold(null);
  }, [rowId, hold]);

  // Someone else deleted the row under the hands of whoever types in it.
  const typesIn = useRef<string | null>(null);
  useEffect(() => {
    if (!state.editing) typesIn.current = null;
    else if (rowId) typesIn.current = rowId;
    else if (typesIn.current && !rowNow(here.databaseId, typesIn.current)) {
      typesIn.current = null;
      grid.set({ editing: null });
      tell("Someone deleted that row");
    }
  });

  if (!cell || !at) return null;
  const { row, column } = cell;
  return (
    <CellEditor
      key={id}
      at={at}
      databaseId={here.databaseId}
      column={column}
      row={row}
      value={here.world.value(row, column) as CellValue}
      start={state.editing?.start}
      onSave={(value, options) =>
        void saveCell(here.databaseId, row, column, value, options)
      }
      onClose={(then) => {
        const range = one({ line: cell.line.key, column: column.id });
        grid.set({ editing: null });
        if (then === "down") grid.select(step(range, { y: 1 }, grid.sheet));
        if (then === "right") grid.select(step(range, { x: 1 }, grid.sheet));
        if (then === "left") grid.select(step(range, { x: -1 }, grid.sheet));
        grid.focus();
      }}
    />
  );
}
