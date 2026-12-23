import type { Node } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import {
  type Holder,
  holdersIn,
  isEmptyBody,
  isToggle,
  lineOf,
  siblingBefore,
  type Unit,
  unitAround,
  unitAt,
  unitsOf,
} from "./units";

/* The lines of text that someone sees, to put the caret in the right one. */

export type IsOpen = (toggle: Node) => boolean;

export const startOf = (line: Unit) => line.pos + 1;
export const endOfLine = (line: Unit) => line.pos + 1 + line.node.content.size;

const lastHolder = (unit: Unit, isOpen: IsOpen): Holder | null => {
  const holder = holdersIn(unit).at(-1) ?? null;
  if (!holder || !isToggle(unit.node)) return holder;
  // What a toggle says when it is empty is not a line of the page.
  return isOpen(unit.node) && !isEmptyBody(holder.node) ? holder : null;
};

/** The last line that shows of a block and what is in it, or null when it ends in
    something that is not text. */
export function lastLine(unit: Unit, isOpen: IsOpen): Unit | null {
  const holder = lastHolder(unit, isOpen);
  const kid = holder && unitsOf(holder).at(-1);
  return kid ? lastLine(kid, isOpen) : lineOf(unit);
}

/** The first line of a block. */
export function firstLine(unit: Unit): Unit | null {
  const own = lineOf(unit);
  if (own) return own;
  const kid = holdersIn(unit).flatMap(unitsOf)[0];
  return kid ? firstLine(kid) : null;
}

export const caretAt = (doc: Node, pos: number) =>
  TextSelection.create(doc, pos);

/** A caret in the block, at its end, or the block itself when it has no text. */
export function caretIn(doc: Node, unit: Unit): Selection {
  const line = lineOf(unit) ?? firstLine(unit);
  if (line) return caretAt(doc, endOfLine(line));
  // Selecting a table selects all its cells, and the next letter takes their place.
  if (unit.node.type.name === "table")
    return Selection.near(doc.resolve(unit.pos + unit.node.nodeSize - 1), -1);
  return NodeSelection.isSelectable(unit.node)
    ? NodeSelection.create(doc, unit.pos)
    : Selection.near(doc.resolve(unit.pos));
}

/** Where the caret goes when what was here is gone: to the end of the line above, or
    else to the start of the one below. */
export function caretNear(doc: Node, at: number, isOpen: IsOpen): Selection {
  const pos = Math.max(0, Math.min(at, doc.content.size));
  const $pos = doc.resolve(pos);
  const above = siblingBefore(doc, { node: doc, pos });
  const around = unitAround($pos);
  const line = above
    ? lastLine(above, isOpen)
    : around && !$pos.nodeBefore
      ? lineOf(around)
      : null;
  if (line) return caretAt(doc, endOfLine(line));
  const here = unitAt(doc, pos);
  const below = here && firstLine(here);
  if (below) return caretAt(doc, startOf(below));
  return Selection.near($pos, -1);
}
