import type React from "react";
import { openMenuFrom } from "../../ui/menuAt";
import { dragLines } from "../dragLines";
import type { Grid } from "./grid";
import { onFillPointer, onGridPointer } from "./pointer";
import { one } from "./range";

/* What a press or a click in a table is about. Cells and the handles in front of them
   have no handlers of their own, which would slow down a long table. */

const partOf = (e: React.SyntheticEvent) => {
  const target = e.target as HTMLElement;
  const row = target.closest<HTMLElement>("[data-line]");
  return {
    press: target.closest<HTMLElement>("[data-press]")?.dataset.press,
    row,
  };
};

export function press(
  e: React.PointerEvent<HTMLElement>,
  grid: () => Grid,
  fill: (line: number | null) => void,
) {
  const { press: what, row } = partOf(e);
  if (what === "grip" && row) {
    const { state, lines, here, chosenRows } = grid();
    const line = lines.find((l) => l.key === row.dataset.line);
    if (!line) return;
    // One of several that are picked takes the others along.
    const rows = state.picked.has(line.row.id) ? chosenRows() : [line.row];
    dragLines(e, here, row, e.currentTarget, rows);
  }
  if (what === "fill") onFillPointer(e, grid, fill);
  else if (!what) onGridPointer(e, grid);
}

export function click(e: React.MouseEvent, grid: () => Grid) {
  const { press: what, row } = partOf(e);
  const id = row?.dataset.row;
  if (!id) return;
  if (what === "open") open(grid(), row.dataset.line ?? "", id);
  if (what === "grip") openMenuFrom(e.target as HTMLElement);
  if (what === "pick") pick(grid(), id, e.shiftKey);
}

/** Opens the row, and the keys go on from it when it is closed again. The button itself is
    only there while the mouse is over the row. */
function open(grid: Grid, line: string, id: string) {
  grid.select(one({ line, column: grid.sheet.columns[0] }));
  grid.focus();
  grid.here.openRow(id);
}

/** Picks a row, or with Shift all from the last one to it. */
function pick(grid: Grid, id: string, isRange: boolean) {
  const { picked, pickedFrom } = grid.state;
  const next = new Set(picked);
  const ids = grid.lines.map((l) => l.row.id);
  const [from, to] = [ids.indexOf(pickedFrom ?? ""), ids.indexOf(id)];
  if (isRange && from >= 0)
    for (const other of ids.slice(Math.min(from, to), Math.max(from, to) + 1))
      next.add(other);
  else if (!next.delete(id)) next.add(id);
  grid.set({ picked: next, pickedFrom: id, range: null });
  grid.focus();
}

/** The menu is about the row under the mouse, unless that is one of those that are
    selected. */
export function chooseUnder(e: React.MouseEvent, grid: Grid) {
  const { row } = partOf(e);
  const line = row?.dataset.line;
  // Fields and the names of columns have no menu of rows.
  if (!row || line === undefined) {
    e.stopPropagation();
    return;
  }
  const at = grid.sheet.lines.indexOf(line);
  const { box, state, sheet } = grid;
  if (state.picked.has(row.dataset.row ?? "")) return;
  if (state.picked.size === 0 && box && at >= box.top && at <= box.bottom)
    return;
  const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-cell]");
  const spot = { line, column: cell?.dataset.cell ?? sheet.columns[0] };
  grid.set({
    range: { from: spot, to: spot },
    picked: new Set(),
    editing: null,
  });
}
