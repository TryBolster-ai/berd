import type { Node, ResolvedPos } from "@tiptap/pm/model";

/* What people see as one block, which is not always one node of the page: each line of
   a list is a block and the list around it is not, and a quote's first line belongs to
   the quote. Handles, keys and menus all work with these "units". */

export interface Unit {
  node: Node;
  pos: number;
}

/** A place that units stand in, one below the other. */
export interface Holder {
  node: Node;
  /** Where its content starts. */
  start: number;
  /** 1 when its first node is the first line of the block itself. */
  skip: number;
}

const named = (...names: string[]) => {
  const all = new Set(names);
  return (node: Node | null | undefined): boolean =>
    Boolean(node && all.has(node.type.name));
};
export const isList = named("bulletList", "orderedList", "taskList");
export const isItem = named("listItem", "taskItem");
export const isBox = named("blockquote", "callout");
export const isToggle = named("details");
export const isColumns = named("columns");
export const isColumn = named("column");
const isPlace = named("doc", "column", "detailsContent");

/** Whether blocks can be inside it for real. Under any other block they are only moved
    in, with the `indent` setting. */
export const holdsBlocks = (node: Node) =>
  isItem(node) || isBox(node) || isToggle(node);

/** The first paragraph in a quote or callout is that block's own text. */
const hasOwnLine = (box: Node) => box.firstChild?.type.name === "paragraph";

export const endOf = ({ node, pos }: Unit) => pos + node.nodeSize;

export function isUnit(node: Node, parent: Node | null, index: number) {
  if (!parent || !node.isBlock || isList(node)) return false;
  if (isItem(node) || isPlace(parent)) return true;
  if (isItem(parent)) return index > 0;
  return isBox(parent) && !(index === 0 && hasOwnLine(parent));
}

/** The innermost block around a place in the page. */
export function unitAround($pos: ResolvedPos): Unit | null {
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (isUnit(node, $pos.node(d - 1), $pos.index(d - 1)))
      return { node, pos: $pos.before(d) };
  }
  return null;
}

/** The block that starts exactly here. */
export function unitAt(doc: Node, pos: number): Unit | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const $pos = doc.resolve(pos);
  const node = $pos.nodeAfter;
  return node && isUnit(node, $pos.parent, $pos.index()) ? { node, pos } : null;
}

export const parentOf = (doc: Node, { pos }: Unit) =>
  unitAround(doc.resolve(pos));

/** The line of text that is the block's own, or null for one without text. */
export function lineOf({ node, pos }: Unit): Unit | null {
  if (node.isTextblock) return { node, pos };
  const first = node.firstChild;
  if (!first || !holdsBlocks(node) || (isBox(node) && !hasOwnLine(node)))
    return null;
  return { node: first, pos: pos + 1 };
}

/** Where the blocks inside this one are. Several places for columns. */
export function holdersIn({ node, pos }: Unit): Holder[] {
  if (isColumns(node)) {
    const all: Holder[] = [];
    node.forEach((column, at) => {
      all.push({ node: column, start: pos + at + 2, skip: 0 });
    });
    return all;
  }
  if (isToggle(node)) {
    const [title, body] = node.children;
    return [{ node: body, start: pos + title.nodeSize + 2, skip: 0 }];
  }
  if (!holdsBlocks(node)) return [];
  return [
    { node, start: pos + 1, skip: isBox(node) && !hasOwnLine(node) ? 0 : 1 },
  ];
}

export const pageOf = (doc: Node): Holder => ({ node: doc, start: 0, skip: 0 });

export function unitsOf({ node, start, skip }: Holder): Unit[] {
  const units: Unit[] = [];
  node.forEach((child, at, index) => {
    if (index < skip) return;
    const pos = start + at;
    if (isList(child))
      child.forEach((item, offset) => {
        units.push({ node: item, pos: pos + 1 + offset });
      });
    else units.push({ node: child, pos });
  });
  return units;
}

export const kidsOf = (unit: Unit) => holdersIn(unit).flatMap(unitsOf);

/** Whether nothing was written in a toggle yet: it always has one empty line. */
export const isEmptyBody = (body: Node) =>
  body.childCount === 1 &&
  body.firstChild?.type.name === "paragraph" &&
  body.firstChild.content.size === 0;

/** The nodes that are inside a block, without its own line. */
export const insideOf = (unit: Unit): readonly Node[] =>
  isColumns(unit.node)
    ? []
    : holdersIn(unit).flatMap(({ node, skip }) =>
        isToggle(unit.node) && isEmptyBody(node)
          ? []
          : node.children.slice(skip),
      );

/** The block above, in the same place. Looks past the edge of a list. */
export function siblingBefore(doc: Node, { pos }: Unit): Unit | null {
  let $pos = doc.resolve(pos);
  if (!$pos.nodeBefore && isList($pos.parent))
    $pos = doc.resolve($pos.before());
  const before = $pos.nodeBefore;
  if (!before) return null;
  const last = isList(before) ? before.lastChild : null;
  if (last) return { node: last, pos: $pos.pos - 1 - last.nodeSize };
  return unitAt(doc, $pos.pos - before.nodeSize);
}

/** The block below, in the same place. */
export function siblingAfter(doc: Node, unit: Unit): Unit | null {
  let $pos = doc.resolve(endOf(unit));
  if (!$pos.nodeAfter && isList($pos.parent)) $pos = doc.resolve($pos.after());
  const after = $pos.nodeAfter;
  if (!after) return null;
  return isList(after) ? unitAt(doc, $pos.pos + 1) : unitAt(doc, $pos.pos);
}

/** The node that has the `indent` of a block: for a line of a list, the list. */
export function outerOf(doc: Node, { node, pos }: Unit): Unit {
  const $pos = doc.resolve(pos);
  return isList($pos.parent)
    ? { node: $pos.parent, pos: $pos.before() }
    : { node, pos };
}
export const indentOf = (doc: Node, unit: Unit): number =>
  Number(outerOf(doc, unit).node.attrs.indent) || 0;

/** The blocks that are moved in below this one. They go where it goes. */
export function followersOf(doc: Node, unit: Unit): Unit[] {
  const own = indentOf(doc, unit);
  const found: Unit[] = [];
  let next = siblingAfter(doc, unit);
  while (next && indentOf(doc, next) > own) {
    found.push(next);
    next = siblingAfter(doc, next);
  }
  return found;
}

export const withFollowers = (doc: Node, unit: Unit): Unit[] => [
  unit,
  ...followersOf(doc, unit),
];

/** Every block in reading order, with the ones inside others. `isOpen` leaves out what
    a closed toggle hides. */
export function allUnits(
  doc: Node,
  isOpen: (toggle: Node) => boolean = () => true,
): Unit[] {
  const all: Unit[] = [];
  const add = (unit: Unit) => {
    all.push(unit);
    if (!isToggle(unit.node) || isOpen(unit.node)) kidsOf(unit).forEach(add);
  };
  unitsOf(pageOf(doc)).forEach(add);
  return all;
}

/** Without the blocks that are inside another one of the list. */
export function outermost(units: Unit[]): Unit[] {
  const sorted = [...units].sort((a, b) => a.pos - b.pos);
  const kept: Unit[] = [];
  for (const unit of sorted) {
    const last = kept.at(-1);
    if (!last || unit.pos >= endOf(last)) kept.push(unit);
  }
  return kept;
}

/** The blocks from one to another, whichever comes first. */
export function unitsBetween(doc: Node, a: number, b: number): Unit[] {
  const [from, to] = a < b ? [a, b] : [b, a];
  return outermost(allUnits(doc).filter(({ pos }) => pos >= from && pos <= to));
}

/** Finds blocks by id, because positions move when others type. */
export function unitsById(doc: Node, ids: Iterable<string>): Unit[] {
  const wanted = new Set(ids);
  if (wanted.size === 0) return [];
  const found: Unit[] = [];
  doc.descendants((node, pos, parent, index) => {
    if (found.length === wanted.size) return false;
    if (wanted.has(node.attrs.blockId)) {
      const unit = isUnit(node, parent, index)
        ? { node, pos }
        : unitAround(doc.resolve(pos + 1));
      if (unit && !found.some((f) => f.pos === unit.pos)) found.push(unit);
    }
    return !node.isTextblock;
  });
  return found;
}
export const unitById = (doc: Node, id: string): Unit | null =>
  unitsById(doc, [id])[0] ?? null;

export const idsOf = (units: Unit[]): string[] =>
  units.flatMap(({ node }) => (node.attrs.blockId ? [node.attrs.blockId] : []));
