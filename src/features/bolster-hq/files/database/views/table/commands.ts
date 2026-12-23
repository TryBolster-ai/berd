import { tell } from "../../../drive/tell";
import type { HqFile } from "../../../types";
import { hasEditor } from "../../cells/CellEditor";
import type { CellValue, Column } from "../../model";
import { databaseActions } from "../../store/actions";
import { today } from "../../store/clock";
import { finder } from "../../store/find";
import { trashRows } from "../rowEntries";
import { copyCells, type Copied } from "./clipboard";
import type { Grid } from "./grid";
import { planClear, planFill, planPaste } from "./paste";
import { type Box, one } from "./range";

/* What the keys, the mouse and the menus of a table do. */

const columnsIn = (grid: Grid, box: Box): Column[] =>
  grid.here.columns.slice(box.left, box.right + 1);
const rowsIn = (grid: Grid, box: Box): HqFile[] =>
  grid.lines.slice(box.top, box.bottom + 1).map((l) => l.row);

/** The cell that is typed in, or null when there is none. */
export function activeCell(grid: Grid) {
  const from = grid.state.range?.from;
  const line = grid.lines.find((l) => l.key === from?.line);
  const column = grid.here.columns.find((c) => c.id === from?.column);
  return line && column ? { line, row: line.row, column } : null;
}

/** Opens a cell, or ticks a checkbox. */
export function startEditing(grid: Grid, start?: string): void {
  const cell = activeCell(grid);
  if (!cell || grid.here.readOnly) return;
  const { column } = cell;
  if (column.type === "checkbox") {
    toggle(grid);
    return;
  }
  if (hasEditor(column.type))
    grid.set({ editing: start === undefined ? {} : { start } });
}

/** Ticks all selected checkboxes, or takes the ticks away when all have one. */
export function toggle(grid: Grid): boolean {
  const { box, here } = grid;
  if (!box || here.readOnly) return false;
  const checks = columnsIn(grid, box).filter((c) => c.type === "checkbox");
  if (checks.length === 0) return false;
  const rows = rowsIn(grid, box);
  const on = !rows.every((r) =>
    checks.every((c) => here.world.value(r, c) === true),
  );
  void databaseActions.edit(
    here.databaseId,
    ...rows.map((r) => ({
      id: r.id,
      values: Object.fromEntries(checks.map((c) => [c.id, on || null])),
    })),
  );
  return true;
}

export function clear(grid: Grid) {
  const { box, here, state } = grid;
  if (here.readOnly) return;
  if (state.picked.size > 0) return deletePicked(grid);
  if (!box) return;
  void databaseActions.edit(
    here.databaseId,
    ...planClear(rowsIn(grid, box), columnsIn(grid, box)),
  );
}

export function deletePicked(grid: Grid) {
  // Not those that a search or a filter has hidden since.
  const ids = grid.chosenRows().map((r) => r.id);
  grid.set({ picked: new Set(), range: null });
  trashRows(grid.here.databaseId, ids);
}

export function duplicate(grid: Grid) {
  const ids = grid.chosenRows().map((r) => r.id);
  if (!grid.here.readOnly && ids.length)
    void databaseActions.duplicate(grid.here.databaseId, ids);
}

/** What is selected, for the clipboard. */
export function copied(grid: Grid) {
  const { state, here, box } = grid;
  if (state.picked.size > 0)
    return copyCells(grid.chosenRows(), here.columns, here.world);
  return box && copyCells(rowsIn(grid, box), columnsIn(grid, box), here.world);
}

export async function paste(grid: Grid, cells: Copied) {
  const { here, box } = grid;
  if (!box || here.readOnly) return;
  const plan = planPaste(cells, {
    rows: grid.lines.map((l) => l.row),
    columns: here.columns,
    at: box,
    find: finder(here.world, today()),
  });
  const high = Math.max(cells.text.length, box.bottom - box.top + 1);
  const wide = Math.max(cells.text[0]?.length ?? 1, box.right - box.left + 1);
  const { lines, columns } = grid.sheet;
  grid.select({
    from: { line: lines[box.top], column: columns[box.left] },
    to: {
      line: lines[Math.min(lines.length, box.top + high) - 1],
      column: columns[Math.min(columns.length, box.left + wide) - 1],
    },
  });
  databaseActions.save(here.databaseId, plan);
  if (plan.refused)
    tell(
      plan.refused === 1
        ? "One cell did not fit its column"
        : `${plan.refused} cells did not fit their columns`,
    );
}

/** Repeats the first row of what is selected in those below it. */
export function fillDown(grid: Grid) {
  const { box } = grid;
  if (box && box.bottom > box.top)
    fill(grid, { ...box, bottom: box.top }, box.bottom);
}

/** Repeats `from` until the line `to`. */
export function fill(grid: Grid, from: Box, to: number) {
  const { here } = grid;
  if (here.readOnly || to <= from.bottom) return;
  const below = { ...from, top: from.bottom + 1, bottom: to };
  void databaseActions.edit(
    here.databaseId,
    ...planFill(
      rowsIn(grid, from),
      rowsIn(grid, below),
      columnsIn(grid, from),
      (row, column) => here.world.value(row, column) as CellValue,
    ),
  );
}

/** Adds a row and starts with its name. */
export function addAndName(
  grid: Grid,
  where: { group?: string; before?: string | null } = {},
) {
  const id = grid.here.addRow(where);
  if (!id) return;
  const line = where.group === undefined ? id : `${where.group}|${id}`;
  const column = grid.here.columns[0];
  grid.set({ range: one({ line, column: column.id }), editing: {} });
}
