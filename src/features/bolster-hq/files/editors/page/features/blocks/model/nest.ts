import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import {
  appendTo,
  freshCopy,
  insertBlocks,
  moveIn,
  moveUnits,
  nameUnit,
  removeUnits,
  shiftUnits,
  standalone,
} from "./changes";
import {
  endOf,
  followersOf,
  holdsBlocks,
  indentOf,
  isColumn,
  isList,
  outerOf,
  outermost,
  parentOf,
  siblingAfter,
  siblingBefore,
  type Unit,
  unitById,
  withFollowers,
} from "./units";

/* Moving blocks in, out, up and down, and copying them. What is inside a block or moved
   in below it always goes along, as in Notion. */

/** Blocks that are not inside or below another one of these. */
export function rootsOf(tr: Transaction, units: Unit[]): Unit[] {
  const carried = new Set<number>();
  return outermost(units).filter((unit) => {
    if (carried.has(unit.pos)) return false;
    for (const f of followersOf(tr.doc, unit)) carried.add(f.pos);
    return true;
  });
}

/** Does something with each block by its id, because every step moves the next ones. */
function each(
  tr: Transaction,
  units: Unit[],
  act: (tr: Transaction, unit: Unit) => boolean,
): boolean {
  const ids = rootsOf(tr, units).map((u) => nameUnit(tr, u));
  let changed = false;
  for (const id of ids) {
    const unit = unitById(tr.doc, id);
    if (unit && act(tr, unit)) changed = true;
  }
  return changed;
}

/** The nearest block above that is not further in than this one. Looks at the nodes
    themselves, because there can be a whole page of blocks further in between. */
function levelAbove(doc: Node, unit: Unit): Unit | null {
  const outer = outerOf(doc, unit);
  const isInList =
    outer.pos !== unit.pos && unit.node !== outer.node.firstChild;
  if (isInList) return siblingBefore(doc, unit);
  const $pos = doc.resolve(outer.pos);
  let { pos } = outer;
  for (let i = $pos.index() - 1; i >= 0; i--) {
    const { nodeSize, attrs } = $pos.parent.child(i);
    if ((attrs.indent || 0) <= (outer.node.attrs.indent || 0))
      return siblingBefore(doc, { ...outer, pos });
    pos -= nodeSize;
  }
  return null;
}

/** The block above that this one could be moved in below. */
function above({ doc }: Transaction, unit: Unit): Unit | null {
  const next = levelAbove(doc, unit);
  return next && indentOf(doc, next) === indentOf(doc, unit) ? next : null;
}

/* Under a title, a divider or a picture nothing can be moved in, as in Notion. */
const canCarry = ({ node }: Unit) => node.type.name === "paragraph";

function indentOne(tr: Transaction, unit: Unit): boolean {
  const target = above(tr, unit);
  if (!target) return false;
  const family = withFollowers(tr.doc, unit);
  if (holdsBlocks(target.node)) {
    const own = indentOf(tr.doc, unit);
    const blocks = standalone(tr.doc, family).map((b) => moveIn(b, -own));
    // Out first, because the place it goes to is above it and stays where it is.
    removeUnits(tr, family);
    const still = tr.doc.nodeAt(target.pos);
    if (still) appendTo(tr, { node: still, pos: target.pos }, blocks);
    return true;
  }
  if (!canCarry(target)) return false;
  shiftUnits(tr, family, 1);
  return true;
}
/** Tab: into the list item, toggle or box above it, or moved in below the text above. */
export const indentUnits = (tr: Transaction, units: Unit[]) =>
  each(tr, units, indentOne);

function outdentOne(tr: Transaction, unit: Unit): boolean {
  const own = indentOf(tr.doc, unit);
  const family = withFollowers(tr.doc, unit);
  if (own > 0) {
    shiftUnits(tr, family, -1);
    return true;
  }
  const parent = parentOf(tr.doc, unit);
  if (!parent || !holdsBlocks(parent.node)) return false;
  leaveParent(tr, unit, parent, family);
  return true;
}

/** Out to below the block it is in. The ones after it in there stay where they are on
    the screen, which puts them inside or below it. */
function leaveParent(
  tr: Transaction,
  unit: Unit,
  parent: Unit,
  family: Unit[],
) {
  const { doc } = tr;
  const level = indentOf(doc, parent);
  const later: Unit[] = [];
  let next = siblingAfter(doc, family[family.length - 1]);
  while (next) {
    later.push(next);
    next = siblingAfter(doc, next);
  }
  const adopts = holdsBlocks(unit.node);
  const blocks = standalone(doc, family).map((b) => moveIn(b, level));
  const rest = standalone(doc, later).map((b) =>
    adopts ? b : moveIn(b, level + 1),
  );
  const id = nameUnit(tr, unit);
  removeUnits(tr, [...family, ...later]);
  const left = tr.doc.nodeAt(parent.pos);
  if (!left) return;
  const after = parent.pos + left.nodeSize;
  insertBlocks(tr, after, adopts ? blocks : [...blocks, ...rest]);
  if (!adopts || rest.length === 0) return;
  const moved = unitById(tr.doc, id);
  if (moved) appendTo(tr, moved, rest);
}
/** Shift+Tab. */
export const outdentUnits = (tr: Transaction, units: Unit[]) =>
  each(tr, [...units].reverse(), outdentOne);

/** Where blocks go when they are moved one place up or down. */
function nextPlace(
  tr: Transaction,
  family: Unit[],
  dir: -1 | 1,
): { pos: number; indent: number } | null {
  const { doc } = tr;
  const first = family[0];
  const own = indentOf(doc, first);
  const next =
    dir < 0
      ? levelAbove(doc, first)
      : siblingAfter(doc, family[family.length - 1]);
  if (next && indentOf(doc, next) >= own) {
    const end = withFollowers(doc, next).at(-1) ?? next;
    return { pos: dir < 0 ? next.pos : endOf(end), indent: own };
  }
  // The end of what the text above has below it, or of the whole place.
  if (own > 0) {
    if (dir < 0 && next) return { pos: next.pos, indent: indentOf(doc, next) };
    return { pos: endOf(family[family.length - 1]), indent: own - 1 };
  }
  const parent = parentOf(doc, first);
  if (!parent || !holdsBlocks(parent.node)) return null;
  return {
    pos: dir < 0 ? parent.pos : endOf(parent),
    indent: indentOf(doc, parent),
  };
}

/** Moves blocks past the next one, or out of the block they are in at its edge. */
export function moveBy(tr: Transaction, units: Unit[], dir: -1 | 1): boolean {
  const family = outermost(
    rootsOf(tr, units).flatMap((u) => withFollowers(tr.doc, u)),
  );
  if (family.length === 0) return false;
  const place = nextPlace(tr, family, dir);
  if (!place) return false;
  const own = indentOf(tr.doc, family[0]);
  if (place.pos === endOf(family[family.length - 1]))
    shiftUnits(tr, family, place.indent - own);
  else moveUnits(tr, family, place.pos, place.indent - own);
  return true;
}

/** Copies blocks to right below them. Returns the ids of the copies. */
export function duplicateUnits(tr: Transaction, units: Unit[]): string[] {
  const family = outermost(units.flatMap((u) => withFollowers(tr.doc, u)));
  const last = family.at(-1);
  if (!last) return [];
  const blocks = standalone(tr.doc, family).map(freshCopy);
  insertBlocks(tr, endOf(last), blocks);
  return blocks.flatMap((b) =>
    (isList(b) ? b.children : [b]).map((n) => String(n.attrs.blockId)),
  );
}

/** The place right below a block, after what belongs to it. In a list that is between
    two lines. */
export const placeBelow = (tr: Transaction, unit: Unit) =>
  endOf(withFollowers(tr.doc, unit).at(-1) ?? unit);

/** The block that stands directly in the page or in a column around this one. */
export function topOf(tr: Transaction, unit: Unit): Unit {
  let top = unit;
  for (;;) {
    const { parent, depth } = tr.doc.resolve(outerOf(tr.doc, top).pos);
    if (depth === 0 || isColumn(parent)) return top;
    const next = parentOf(tr.doc, top);
    if (!next) return top;
    top = next;
  }
}
