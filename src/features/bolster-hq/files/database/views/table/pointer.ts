import { pull } from "../../ui/pull";
import { fill, startEditing } from "./commands";
import type { Grid } from "./grid";
import { one, type Spot } from "./range";

/* The mouse in a table. A finger selects with a tap and otherwise scrolls. */

/** The cell under a point, or null. */
function spotAt(x: number, y: number, inside: HTMLElement): Spot | null {
  const el = document.elementFromPoint(x, y);
  const cell = el?.closest<HTMLElement>("[data-cell]");
  return cell && inside.contains(cell) ? spotOf(cell) : null;
}
const spotOf = (cell: HTMLElement): Spot | null => {
  const line = cell.closest<HTMLElement>("[data-line]")?.dataset.line;
  const column = cell.dataset.cell;
  return line !== undefined && column ? { line, column } : null;
};
const same = (a: Spot | undefined, b: Spot) =>
  a?.line === b.line && a.column === b.column;

/** What a finger that is down now will do when it turns out to be a tap. */
let forgetTap = () => {};

/** One press selects a cell, and the next one opens it. Pulling selects several. */
export function onGridPointer(
  e: React.PointerEvent<HTMLElement>,
  grid: () => Grid,
) {
  const target = e.target as HTMLElement;
  const cell = target.closest<HTMLElement>("[data-cell]");
  const table = e.currentTarget;
  if (!cell || e.button !== 0 || target.closest("button, a, input")) return;
  const spot = spotOf(cell);
  if (!spot) return;
  const { state, here } = grid();
  const isActive = same(state.range?.from, spot) && same(state.range?.to, spot);
  const column = here.columns.find((c) => c.id === spot.column);

  if (e.pointerType === "touch") {
    // The tap comes as a click, after it is clear that the finger did not scroll.
    const tap = () => {
      grid().set({ range: one(spot), picked: new Set() });
      if (isActive || column?.type === "checkbox")
        requestAnimationFrame(() => startEditing(grid()));
    };
    forgetTap();
    forgetTap = () => cell.removeEventListener("click", tap);
    cell.addEventListener("click", tap, { once: true });
    return;
  }

  if (e.shiftKey && state.range) {
    grid().select({ from: state.range.from, to: spot });
    grid().focus();
    e.preventDefault();
    return;
  }
  grid().set({ range: one(spot), picked: new Set(), editing: null });
  grid().focus();
  let hasMoved = false;
  pull(e, {
    onMove: (x, y) => {
      const to = spotAt(e.clientX + x, e.clientY + y, table);
      const { range } = grid().state;
      if (!to || !range || same(range.to, to)) return;
      hasMoved = true;
      grid().set({ range: { from: range.from, to } });
    },
    onEnd: (_x, _y, isDone) => {
      if (!isDone || hasMoved) return;
      if (isActive || column?.type === "checkbox") startEditing(grid());
    },
  });
}

/**
 * Pulls the corner of what is selected down over more rows.
 *
 * @param show the last line that would be filled, or null when it is over
 */
export function onFillPointer(
  e: React.PointerEvent<HTMLElement>,
  grid: () => Grid,
  show: (line: number | null) => void,
) {
  const table = e.currentTarget.closest<HTMLElement>("[role=grid]");
  const { box } = grid();
  if (!table || !box) return;
  e.stopPropagation();
  let to = box.bottom;
  pull(e, {
    onMove: (x, y) => {
      const spot = spotAt(e.clientX + x, e.clientY + y, table);
      const at = spot ? grid().sheet.lines.indexOf(spot.line) : -1;
      to = Math.max(box.bottom, at);
      show(to);
    },
    onEnd: (_x, _y, isDone) => {
      show(null);
      if (!isDone || to <= box.bottom) return;
      const { sheet, select } = grid();
      fill(grid(), box, to);
      select({
        from: { line: sheet.lines[box.top], column: sheet.columns[box.left] },
        to: { line: sheet.lines[to], column: sheet.columns[box.right] },
      });
    },
  });
}
