import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import {
  appendTo,
  moveIn,
  moveUnits,
  nameUnit,
  removeUnits,
  standalone,
} from "../model/changes";
import { canStandBeside, putBeside } from "../model/columns";
import type { IsOpen } from "../model/lines";
import { duplicateUnits } from "../model/nest";
import {
  endOf,
  holdsBlocks,
  indentOf,
  isColumns,
  isEmptyBody,
  isToggle,
  kidsOf,
  parentOf,
  siblingAfter,
  siblingBefore,
  type Unit,
  unitById,
  unitsById,
} from "../model/units";

/* Where dragged blocks can go. Every place between two blocks can mean several things:
   after a list, one more line in it, or inside its last line. How far to the right the
   pointer is chooses between them, as in Notion. */

export type Place =
  /** Between two blocks, moved in by `indent`. */
  | { is: "between"; pos: number; indent: number }
  /** Behind everything that is in a block already. */
  | { is: "inside"; target: Unit }
  | { is: "beside"; target: Unit; side: "left" | "right" };

export interface Choice {
  place: Exclude<Place, { is: "beside" }>;
  /** The block whose left edge the line starts at, and steps in from there. */
  under: Unit;
  steps: number;
}

/** What dropping something below a block can mean, the innermost first. */
export function placesBelow(
  doc: Node,
  unit: Unit,
  isOpen: IsOpen = () => true,
): Choice[] {
  const between = (pos: number, indent: number, under: Unit): Choice => ({
    place: { is: "between", pos, indent },
    under,
    steps: indent - indentOf(doc, under),
  });
  const [kid] = kidsOf(unit);
  const isShown = !isToggle(unit.node) || isOpen(unit.node);
  const isBlank = isToggle(unit.node) && isEmptyBody(unit.node.child(1));
  if (kid && isShown && !isBlank && !isColumns(unit.node))
    return [between(kid.pos, indentOf(doc, kid), kid)];

  const choices: Choice[] = [];
  const own = indentOf(doc, unit);
  const next = siblingAfter(doc, unit);
  // Before what is moved in below it, or that would belong to the dropped block.
  if (next && indentOf(doc, next) > own)
    return [between(endOf(unit), indentOf(doc, next), unit)];
  if (holdsBlocks(unit.node))
    choices.push({
      place: { is: "inside", target: unit },
      under: unit,
      steps: 1,
    });
  else if (unit.node.type.name === "paragraph")
    choices.push(between(endOf(unit), own + 1, unit));

  for (let at: Unit | null = unit; at; ) {
    const after = siblingAfter(doc, at);
    const least = after ? indentOf(doc, after) : 0;
    for (let i = indentOf(doc, at); i >= least; i--)
      choices.push(between(endOf(at), i, at));
    if (after) break;
    const parent = parentOf(doc, at);
    at = parent && holdsBlocks(parent.node) ? parent : null;
  }
  return choices;
}

/** What dropping something above a block can mean. */
export function placesAbove(
  doc: Node,
  unit: Unit,
  isOpen: IsOpen = () => true,
): Choice[] {
  let above = siblingBefore(doc, unit);
  if (!above)
    return [
      {
        place: { is: "between", pos: unit.pos, indent: indentOf(doc, unit) },
        under: unit,
        steps: 0,
      },
    ];
  // The last line that shows above it.
  for (;;) {
    if (isColumns(above.node)) break;
    if (isToggle(above.node) && !isOpen(above.node)) break;
    if (isToggle(above.node) && isEmptyBody(above.node.child(1))) break;
    const last = kidsOf(above).at(-1);
    if (!last) break;
    above = last;
  }
  return placesBelow(doc, above, isOpen);
}

/** The place for a pointer this far to the right: the innermost that starts before it. */
export const placeAt = (
  choices: Choice[],
  x: number,
  leftOf: (choice: Choice) => number,
): Choice | null =>
  choices.find((choice) => leftOf(choice) <= x) ?? choices.at(-1) ?? null;

const isWithin = (units: Unit[], pos: number) =>
  units.some((u) => pos > u.pos && pos < endOf(u));

/** Whether the blocks can go there: not into themselves. */
export function canDrop(doc: Node, units: Unit[], place: Place): boolean {
  if (place.is === "between") return !isWithin(units, place.pos);
  const { target } = place;
  const isOne = units.some((u) => target.pos >= u.pos && target.pos < endOf(u));
  if (place.is === "inside") return !isOne;
  return !isOne && canStandBeside(doc, target);
}

/** The same place after something else was changed. */
function moved(
  tr: Transaction,
  place: Place,
  id: string | null,
  start: number,
) {
  if (place.is === "between")
    return { ...place, pos: tr.mapping.slice(start).map(place.pos, -1) };
  const target = id ? unitById(tr.doc, id) : null;
  return target && { ...place, target };
}

/**
 * Puts blocks where they were dropped.
 *
 * @param isCopy leaves the ones that were dragged where they are
 * @returns the ids of the blocks that are there now
 */
export function dropUnits(
  tr: Transaction,
  units: Unit[],
  to: Place,
  isCopy = false,
): string[] {
  const target = to.is === "between" ? null : nameUnit(tr, to.target);
  const own = units.map((u) => nameUnit(tr, u));
  const start = tr.steps.length;
  const ids = isCopy ? duplicateUnits(tr, units) : own;
  const place = moved(tr, to, target, start);
  if (!place) return own;
  const now = unitsById(tr.doc, ids).sort((a, b) => a.pos - b.pos);
  const base = Math.min(...now.map((u) => indentOf(tr.doc, u)));
  if (place.is === "between")
    moveUnits(tr, now, place.pos, place.indent - base);
  else if (place.is === "beside") putBeside(tr, now, place.target, place.side);
  else {
    const blocks = standalone(tr.doc, now).map((b) => moveIn(b, -base));
    removeUnits(tr, now);
    const left = target && unitById(tr.doc, target);
    if (left) appendTo(tr, left, blocks);
  }
  return ids;
}
