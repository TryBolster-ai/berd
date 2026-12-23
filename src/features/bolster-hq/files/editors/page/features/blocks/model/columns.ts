import type { Node, Schema } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { moveIn, removeUnits, replaceUnit, standalone } from "./changes";
import { indentOf, isColumn, type Unit } from "./units";

/* Blocks beside each other. A column is as wide as its share of the row, so that rows
   look right on any screen. */

export const MOST_COLUMNS = 5;
/** No column gets smaller than this share of an equal one. */
const NARROWEST = 0.3;

/** An agent can write any number there, and one column must not push the others out. */
export const shareOf = (column: Node) =>
  Math.min(Math.max(Number(column.attrs.width) || 1, 0.1), 10);

export const makeColumns = (schema: Schema, count: number): Node => {
  const { columns, column, paragraph } = schema.nodes;
  return columns.create(
    null,
    Array.from({ length: count }, () =>
      column.create(null, paragraph.create()),
    ),
  );
};

/** Whether something can stand beside this block. Columns are not put in columns, and
    a row is full at five. */
export function canStandBeside(doc: Node, target: Unit): boolean {
  const $pos = doc.resolve(target.pos);
  if (target.node.type.name === "columns") return false;
  for (let d = $pos.depth; d > 0; d--)
    if (isColumn($pos.node(d)))
      return $pos.node(d - 1).childCount < MOST_COLUMNS;
  return true;
}

/**
 * Moves blocks beside another one. In a row of columns they become a column next to
 * the one the block is in, otherwise the two become a row.
 *
 * @param target a block that stands directly in the page or in a column
 */
export function putBeside(
  tr: Transaction,
  units: Unit[],
  target: Unit,
  side: "left" | "right",
) {
  const { doc } = tr;
  const { columns, column } = doc.type.schema.nodes;
  const base = Math.min(...units.map((u) => indentOf(doc, u)));
  const added = column.create(
    null,
    standalone(doc, units).map((b) => moveIn(b, -base)),
  );
  const start = tr.steps.length;
  const $target = doc.resolve(target.pos);
  let depth = $target.depth;
  while (depth > 0 && !isColumn($target.node(depth))) depth--;
  if (depth > 0) {
    tr.insert(
      side === "left" ? $target.before(depth) : $target.after(depth),
      added,
    );
    removeUnits(tr, mapped(tr, start, units));
    return;
  }
  const stays = column.create(
    null,
    standalone(doc, [target]).map((b) => moveIn(b, -indentOf(doc, target))),
  );
  const row = columns.create(
    null,
    side === "left" ? [added, stays] : [stays, added],
  );
  // The target is replaced last, so that what is dragged away from next to it is right.
  const others = units.filter((u) => u.pos !== target.pos);
  removeUnits(tr, others);
  const at = tr.mapping.slice(start).map(target.pos, 1);
  const node = tr.doc.nodeAt(at);
  if (!node) return;
  replaceUnit(tr, { node, pos: at }, [row]);
}

const mapped = (tr: Transaction, start: number, units: Unit[]): Unit[] => {
  const moved = tr.mapping.slice(start);
  return units.map(({ node, pos }) => ({ node, pos: moved.map(pos, 1) }));
};

/** The shares after the line between two columns was dragged by `delta` pixels. */
export function resized(
  shares: number[],
  index: number,
  delta: number,
  width: number,
): number[] {
  const total = shares.reduce((a, b) => a + b, 0);
  const [a, b] = [shares[index - 1], shares[index]];
  const least = (total / shares.length) * NARROWEST;
  const by = Math.max(least - a, Math.min(b - least, (delta / width) * total));
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return shares.map((share, i) =>
    round(i === index - 1 ? a + by : i === index ? b - by : share),
  );
}

export function setShares(tr: Transaction, row: Unit, shares: number[]) {
  row.node.forEach((_column, at, i) => {
    tr.setNodeAttribute(row.pos + 1 + at, "width", shares[i]);
  });
}
