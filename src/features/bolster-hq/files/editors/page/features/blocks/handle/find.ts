import type { EditorView } from "@tiptap/pm/view";
import type { IsOpen } from "../model/lines";
import {
  type Holder,
  holdersIn,
  isColumns,
  isEmptyBody,
  isToggle,
  lineOf,
  pageOf,
  type Unit,
  unitsOf,
} from "../model/units";

/* Which block is where on the screen. */

/** How wide one step in is, in pixels. The same as in page.css and looks.css. */
export const STEP = 24;

export const rectOf = (view: EditorView, pos: number): DOMRect | null => {
  const el = view.nodeDOM(pos);
  return el instanceof HTMLElement ? el.getBoundingClientRect() : null;
};

/** Where a block starts. The sign of a line in a list stands before its box. */
export const leftEdge = ({ node }: Unit, rect: DOMRect) =>
  rect.left - (node.type.name === "listItem" ? STEP : 0);

/** The line of text of a block, or all of it when it has none. */
export function ownRect(view: EditorView, unit: Unit): DOMRect | null {
  const line = lineOf(unit);
  return rectOf(view, line ? line.pos : unit.pos);
}

/** The places inside a block that can be seen. */
export const openHolders = (unit: Unit, isOpen: IsOpen): Holder[] =>
  isToggle(unit.node) && !isOpen(unit.node) ? [] : holdersIn(unit);

/** The block of a place that is at this height, or the nearest one. Asks for few
    places on the screen, so that a long page is as quick as a short one. */
function atHeight(view: EditorView, units: Unit[], y: number): Unit | null {
  let [low, high] = [0, units.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    const rect = rectOf(view, units[middle].pos);
    // The space between two blocks belongs to the upper one until halfway.
    const next = rectOf(view, units[middle + 1].pos);
    if (!rect || !next) return units[middle];
    if (y < (rect.bottom + next.top) / 2) high = middle;
    else low = middle + 1;
  }
  return units[low] ?? null;
}

/** The column that is here. On a phone they are below each other. */
function columnAt(
  view: EditorView,
  row: Unit,
  { x, y }: { x: number; y: number },
): Holder | null {
  const all = holdersIn(row);
  const rects = all.map((h) => rectOf(view, h.start - 1));
  const isStacked =
    rects.length > 1 && (rects[1]?.top ?? 0) >= (rects[0]?.bottom ?? 0) - 1;
  const index = rects.findIndex((r) =>
    r ? (isStacked ? y < r.bottom : x < r.right) : false,
  );
  return all[index] ?? all.at(-1) ?? null;
}

/** The innermost block at a point. Beside the page it is the one at that height. */
export function unitAtPoint(
  view: EditorView,
  point: { x: number; y: number },
  isOpen: IsOpen,
): Unit | null {
  let unit = atHeight(view, unitsOf(pageOf(view.state.doc)), point.y);
  for (let found = unit; found; ) {
    unit = found;
    found = null;
    if (isColumns(unit.node)) {
      const column = columnAt(view, unit, point);
      if (column) found = atHeight(view, unitsOf(column), point.y);
      continue;
    }
    const [holder] = openHolders(unit, isOpen);
    if (!holder || (isToggle(unit.node) && isEmptyBody(holder.node))) break;
    const kids = unitsOf(holder);
    const first = kids[0] && rectOf(view, kids[0].pos);
    const own = ownRect(view, unit);
    // On its own line it is the block itself.
    const edge =
      lineOf(unit) && own && first ? (own.bottom + first.top) / 2 : -1;
    if (first && point.y >= edge) found = atHeight(view, kids, point.y);
  }
  return unit;
}
