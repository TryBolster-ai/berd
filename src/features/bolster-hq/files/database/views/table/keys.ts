import { isComposing } from "../../../../chat/composing";
import { isMod } from "../../../editors/useShortcuts";
import { stepRows } from "../stepRows";
import {
  activeCell,
  addAndName,
  clear,
  duplicate,
  fillDown,
  startEditing,
  toggle,
} from "./commands";
import type { Grid } from "./grid";
import { everything, next, one, step } from "./range";

const ARROWS: Record<string, { x?: number; y?: number }> = {
  ArrowUp: { y: -1 },
  ArrowDown: { y: 1 },
  ArrowLeft: { x: -1 },
  ArrowRight: { x: 1 },
  PageUp: { y: -15 },
  PageDown: { y: 15 },
};
const FAR = 1_000_000;

/** The keys of a table, as in every spreadsheet. */
export function onGridKey(e: React.KeyboardEvent, grid: Grid) {
  if (e.target !== e.currentTarget || isComposing(e) || grid.state.editing)
    return;
  const { state, sheet, here } = grid;
  const mod = isMod(e);
  const done = () => {
    e.preventDefault();
    e.stopPropagation();
  };

  if (mod && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === "a") {
      done();
      grid.set({ range: everything(sheet), picked: new Set() });
      return;
    }
    if (key === "d") {
      done();
      if (state.picked.size > 0) duplicate(grid);
      else fillDown(grid);
      return;
    }
  }

  // Coming in with Tab, the first key selects the first cell.
  if (!state.range && sheet.lines.length > 0 && e.key in ARROWS) {
    done();
    grid.select(one({ line: sheet.lines[0], column: sheet.columns[0] }));
    return;
  }
  const cell = activeCell(grid);
  if (e.key === "Escape") {
    if (!state.range && state.picked.size === 0) return;
    const { range } = state;
    const isWide = range && (range.from !== range.to || state.picked.size > 0);
    // First the row that is open beside the table goes, and its cell stays selected.
    if (here.openId && !isWide) return;
    done();
    grid.set({ picked: new Set(), range: isWide ? one(range.from) : null });
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    done();
    clear(grid);
    return;
  }
  if (!cell || !state.range) return;

  if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    done();
    if (!here.readOnly)
      stepRows(
        here,
        grid.chosenRows(),
        e.key === "ArrowUp" ? -1 : 1,
        cell.line.group,
      );
    return;
  }
  const arrow = ARROWS[e.key];
  if (arrow) {
    done();
    const by = mod
      ? { x: (arrow.x ?? 0) * FAR, y: (arrow.y ?? 0) * FAR }
      : arrow;
    grid.select(step(state.range, by, sheet, e.shiftKey));
    return;
  }
  switch (e.key) {
    case "Home":
    case "End":
      done();
      grid.select(
        step(
          state.range,
          { x: e.key === "Home" ? -FAR : FAR },
          sheet,
          e.shiftKey,
        ),
      );
      return;
    case "Tab": {
      const to = next(state.range, e.shiftKey, sheet);
      const isEnd =
        to.from.line === state.range.from.line &&
        to.from.column === state.range.from.column;
      // Past the last cell, Tab leaves the table.
      if (isEnd) return;
      done();
      grid.select(to);
      return;
    }
    case "Enter":
      done();
      if (mod) here.openRow(cell.row.id);
      else if (e.shiftKey)
        addAndName(grid, { group: cell.line.group, before: after(grid) });
      else startEditing(grid);
      return;
    case " ":
      done();
      if (e.shiftKey)
        grid.set({
          picked: new Set(grid.chosenRows().map((r) => r.id)),
          pickedFrom: cell.row.id,
        });
      else if (!toggle(grid)) here.openRow(cell.row.id);
      return;
    case "F2":
      done();
      startEditing(grid);
      return;
  }
  // Any letter starts typing in the cell.
  if (e.key.length === 1 && !mod && !e.ctrlKey && !e.metaKey) {
    done();
    startEditing(grid, e.key);
  }
}

/** The row below the active one, to put a new one before it. */
function after(grid: Grid): string | null {
  const at = grid.lines.findIndex((l) => l.key === grid.state.range?.from.line);
  return grid.lines[at + 1]?.row.id ?? null;
}
