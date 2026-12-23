import { newBlockId } from "@hq-shared/page/extensions.mjs";
import { Fragment, type Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import {
  endOf,
  isColumn,
  isColumns,
  isEmptyBody,
  isList,
  isToggle,
  outerOf,
  type Unit,
} from "./units";

/* The few changes that all others are made of. They keep the page tidy as they go: two
   lists that touch become one, so that numbers go on counting, a list or column that
   lost its last block is gone, and a place that needs a block always has one. */

const LOOSE = { blockId: null, suggestion: null };
/** The settings for a new block that looks like this one but is another one. */
export const looksOf = (node: Node) => ({ ...node.attrs, ...LOOSE });

const has = (node: Node, setting: string) =>
  node.type.spec.attrs?.[setting] !== undefined;

export const withAttrs = (node: Node, attrs: object) =>
  node.type.create({ ...node.attrs, ...attrs }, node.content, node.marks);

/** Changes settings of a block where it is. Making the block anew with other settings
    would let go of the caret or the selection in it. */
export function setAttrs(tr: Transaction, pos: number, attrs: object) {
  for (const [name, value] of Object.entries(attrs))
    tr.setNodeAttribute(pos, name, value);
}

/* Further than this nothing fits next to it. */
const DEEPEST = 10;
export const moveIn = (node: Node, by: number): Node => {
  if (!by || !has(node, "indent")) return node;
  const indent = (Number(node.attrs.indent) || 0) + by;
  return withAttrs(node, {
    indent: Math.min(Math.max(indent, 0), DEEPEST) || null,
  });
};

/** A copy that is a new block, and so is everything in it. */
export function freshCopy(node: Node): Node {
  if (node.isText) return node;
  const inside = Fragment.from(node.children.map(freshCopy));
  const attrs = has(node, "blockId")
    ? { ...node.attrs, blockId: newBlockId() }
    : node.attrs;
  return node.type.create(attrs, inside, node.marks);
}

/** Gives a block an id if it has none yet, to find it again after a change. */
export function nameUnit(tr: Transaction, { node, pos }: Unit): string {
  const known = tr.doc.nodeAt(pos)?.attrs.blockId ?? node.attrs.blockId;
  if (known) return known;
  const id = newBlockId();
  tr.setNodeAttribute(pos, "blockId", id);
  return id;
}

/** A part that is cut off a numbered list counts from 1 again. */
const restart = (list: Node) => (has(list, "start") ? { start: 1 } : {});

/** The blocks as they can stand anywhere. A line of a list brings its kind of list
    along, so a numbered one stays numbered wherever it goes. */
export function standalone(doc: Node, units: Unit[]): Node[] {
  const groups: { outer: Unit; nodes: Node[] }[] = [];
  for (const unit of units) {
    const outer = outerOf(doc, unit);
    const last = groups.at(-1);
    if (last?.outer.pos === outer.pos) last.nodes.push(unit.node);
    else groups.push({ outer, nodes: [unit.node] });
  }
  return groups.map(({ outer: { node }, nodes }) => {
    if (!isList(node)) return node;
    if (nodes.length === node.childCount) return node;
    const isStart = node.firstChild === nodes[0];
    return node.type.create(
      { ...looksOf(node), ...(isStart ? {} : restart(node)) },
      nodes,
    );
  });
}

const sameList = (a: Node, b: Node) =>
  isList(a) &&
  a.type === b.type &&
  (a.attrs.indent || 0) === (b.attrs.indent || 0) &&
  !a.attrs.suggestion &&
  !b.attrs.suggestion;

/** Makes one list of two that touch here. */
export function joinLists(tr: Transaction, pos: number) {
  if (pos < 0 || pos > tr.doc.content.size) return;
  const { nodeBefore, nodeAfter } = tr.doc.resolve(pos);
  if (nodeBefore && nodeAfter && sameList(nodeBefore, nodeAfter)) tr.join(pos);
}

/** Cuts a list in two. Returns the place between the parts. */
function splitList(tr: Transaction, pos: number): number {
  const $pos = tr.doc.resolve(pos);
  const list = $pos.parent;
  if ($pos.index() === 0) return $pos.before();
  if ($pos.index() === list.childCount) return $pos.after();
  const attrs = { ...looksOf(list), ...restart(list) };
  tr.split(pos, 1, [{ type: list.type, attrs }]);
  return pos + 1;
}

/** Puts blocks between two others, or between two lines of a list. */
export function insertBlocks(tr: Transaction, pos: number, blocks: Node[]) {
  if (blocks.length === 0) return;
  const { parent } = tr.doc.resolve(pos);
  if (isList(parent)) {
    const [list] = blocks;
    if (blocks.length === 1 && sameList(list, parent)) {
      tr.insert(pos, list.content);
      return;
    }
  }
  const at = isList(parent) ? splitList(tr, pos) : pos;
  const content = Fragment.from(blocks);
  tr.insert(at, content);
  joinLists(tr, at + content.size);
  joinLists(tr, at);
}

/** Puts other blocks where this one is. */
export function replaceUnit(tr: Transaction, unit: Unit, blocks: Node[]) {
  const { parent } = tr.doc.resolve(unit.pos);
  const content = Fragment.from(blocks);
  if (!isList(parent)) {
    if (blocks.length === 0) return removeUnits(tr, [unit]);
    tr.replaceWith(unit.pos, endOf(unit), content);
    joinLists(tr, unit.pos + content.size);
    joinLists(tr, unit.pos);
    return;
  }
  if (blocks.length === 1 && sameList(blocks[0], parent)) {
    tr.replaceWith(unit.pos, endOf(unit), blocks[0].content);
    return;
  }
  splitList(tr, endOf(unit));
  // The list with only this line in it.
  const from = splitList(tr, unit.pos);
  const alone = tr.doc.nodeAt(from);
  if (!alone) return;
  if (blocks.length === 0) return removeUnits(tr, [{ node: alone, pos: from }]);
  tr.replaceWith(from, from + alone.nodeSize, content);
  joinLists(tr, from + content.size);
  joinLists(tr, from);
}

interface Stretch {
  from: number;
  to: number;
}

/** The stretches to delete, where a list or column that is emptied goes as a whole. */
function stretchesOf(doc: Node, units: Unit[]): Stretch[] {
  let list = units.map((u) => ({ from: u.pos, to: endOf(u) }));
  for (let grew = true; grew; ) {
    grew = false;
    const joined: Stretch[] = [];
    for (const { from, to } of list) {
      const last = joined.at(-1);
      if (last?.to === from) last.to = to;
      else joined.push({ from, to });
    }
    list = joined.map((stretch) => {
      const $from = doc.resolve(stretch.from);
      const { parent } = $from;
      const isWhole =
        (isList(parent) || isColumn(parent) || isColumns(parent)) &&
        $from.parentOffset === 0 &&
        stretch.to === $from.end();
      if (!isWhole) return stretch;
      grew = true;
      return { from: $from.before(), to: $from.after() };
    });
  }
  return list;
}

/** Deletes blocks that are not inside each other, in the order of the page. */
export function removeUnits(tr: Transaction, units: Unit[]) {
  const stretches = stretchesOf(tr.doc, units);
  const inColumns = ({ from }: Stretch) =>
    isColumns(tr.doc.resolve(from).parent);
  const columns = stretches.filter(inColumns);
  const start = tr.steps.length;
  for (const { from, to } of stretches.filter((s) => !inColumns(s)).reverse()) {
    const $from = tr.doc.resolve(from);
    // Something has to be there to write in.
    if ($from.parentOffset === 0 && to === $from.end())
      tr.replaceWith(from, to, tr.doc.type.schema.nodes.paragraph.create());
    else {
      tr.delete(from, to);
      joinLists(tr, from);
    }
  }
  const moved = tr.mapping.slice(start);
  for (const { from, to } of [...columns].reverse())
    removeColumns(tr, moved.map(from, 1), moved.map(to, -1));
}

/** Takes columns away. A single one that is left is no column any more. */
export function removeColumns(tr: Transaction, from: number, to: number) {
  const $from = tr.doc.resolve(from);
  const around = $from.parent;
  const left: Node[] = [];
  around.forEach((column, at) => {
    const pos = $from.start() + at;
    if (pos < from || pos >= to) left.push(column);
  });
  if (left.length > 1) {
    tr.delete(from, to);
    return;
  }
  const at = $from.before();
  const content = left[0]?.content ?? Fragment.empty;
  if (content.size === 0) tr.delete(at, $from.after());
  else tr.replaceWith(at, $from.after(), content);
  joinLists(tr, at + content.size);
  joinLists(tr, at);
}

/** Moves blocks to another place, and in or out by `shift`. */
export function moveUnits(
  tr: Transaction,
  units: Unit[],
  pos: number,
  shift = 0,
) {
  const blocks = standalone(tr.doc, units).map((b) => moveIn(b, shift));
  const start = tr.steps.length;
  // First in, then out, so that the place they go to is never empty in between.
  insertBlocks(tr, pos, blocks);
  const moved = tr.mapping.slice(start);
  removeUnits(
    tr,
    units.map(({ node, pos: was }) => ({ node, pos: moved.map(was, 1) })),
  );
}

/** Moves blocks in or out by a step where they are. A line leaves its list for that. */
export function shiftUnits(tr: Transaction, units: Unit[], by: number) {
  if (!by) return;
  for (const unit of [...units].reverse()) {
    if (outerOf(tr.doc, unit).pos === unit.pos)
      setAttrs(tr, unit.pos, {
        indent: moveIn(unit.node, by).attrs.indent,
      });
    else
      replaceUnit(
        tr,
        unit,
        standalone(tr.doc, [unit]).map((b) => moveIn(b, by)),
      );
  }
}

/** Puts blocks at the end of what a block has inside it. */
export function appendTo(tr: Transaction, target: Unit, blocks: Node[]) {
  if (!isToggle(target.node)) {
    insertBlocks(tr, endOf(target) - 1, blocks);
    return;
  }
  const body = target.node.child(1);
  const to = endOf(target) - 2;
  if (isEmptyBody(body)) tr.replaceWith(to - body.content.size, to, blocks);
  else insertBlocks(tr, to, blocks);
}
