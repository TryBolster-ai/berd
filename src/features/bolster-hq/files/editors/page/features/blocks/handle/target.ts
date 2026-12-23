import type { EditorView } from "@tiptap/pm/view";
import { canStandBeside } from "../model/columns";
import type { IsOpen } from "../model/lines";
import { topOf } from "../model/nest";
import type { Unit } from "../model/units";
import {
  canDrop,
  type Choice,
  type Place,
  placeAt,
  placesAbove,
  placesBelow,
} from "./drop";
import { leftEdge, ownRect, rectOf, STEP, unitAtPoint } from "./find";

/** Where something would land, and the line that shows it. In window coordinates. */
export interface Target {
  place: Place;
  line: { left: number; top: number; width: number; height: number };
}

const THICK = 3;
/** This near to the right edge of a block it goes beside it. */
const BESIDE = 0.12;
const BESIDE_MOST = 72;
/** So far left of a block. Nearer is where the handle is, where dragging starts. */
const BESIDE_LEFT = 52;
/** A little before the edge of a block still counts as that block. */
const SLACK = 6;

function beside(view: EditorView, x: number, unit: Unit): Target | null {
  const { doc, tr } = view.state;
  const target = topOf(tr, unit);
  const rect = rectOf(view, target.pos);
  if (!rect || !canStandBeside(doc, target)) return null;
  const near = Math.min(rect.width * BESIDE, BESIDE_MOST);
  const side =
    x > rect.right - near
      ? "right"
      : x < rect.left - BESIDE_LEFT
        ? "left"
        : null;
  if (!side) return null;
  return {
    place: { is: "beside", target, side },
    line: {
      left: side === "right" ? rect.right + 6 : rect.left - 6 - THICK,
      top: rect.top,
      width: THICK,
      height: rect.height,
    },
  };
}

/** Where dragged blocks go with the pointer here. Null when that is no place for them. */
export function targetAt(
  view: EditorView,
  units: Unit[],
  point: { x: number; y: number },
  isOpen: IsOpen,
): Target | null {
  const { doc } = view.state;
  const unit = unitAtPoint(view, point, isOpen);
  const own = unit && ownRect(view, unit);
  if (!unit || !own) return null;
  const side = beside(view, point.x, unit);
  if (side) return canDrop(doc, units, side.place) ? side : null;

  const isAbove = point.y < (own.top + own.bottom) / 2;
  const choices = (isAbove ? placesAbove : placesBelow)(doc, unit, isOpen);
  const leftOf = ({ under, steps }: Choice) => {
    const rect = rectOf(view, under.pos);
    return rect ? leftEdge(under, rect) + steps * STEP : 0;
  };
  const choice = placeAt(choices, point.x + SLACK, leftOf);
  if (!choice || !canDrop(doc, units, choice.place)) return null;
  const left = leftOf(choice);
  const y = isAbove
    ? own.top - 2
    : (rectOf(view, unit.pos)?.bottom ?? own.bottom);
  const right = rectOf(view, choice.under.pos)?.right ?? own.right;
  return {
    place: choice.place,
    line: {
      left,
      top: Math.round(
        (isAbove ? y : belowOf(view, unit, choices, y)) - THICK / 2,
      ),
      width: Math.max(STEP, right - left),
      height: THICK,
    },
  };
}

/** Under the block's own line when the place is before what is inside it. */
function belowOf(
  view: EditorView,
  unit: Unit,
  [first]: Choice[],
  bottom: number,
): number {
  const { place } = first;
  const own = ownRect(view, unit);
  const isInside =
    place.is === "between" && place.pos < unit.pos + unit.node.nodeSize;
  return (isInside && own ? own.bottom : bottom) + 1;
}
