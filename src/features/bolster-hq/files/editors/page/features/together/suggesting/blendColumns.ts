import { Fragment, type Node } from "@tiptap/pm/model";
import type { At } from "./blendText";
import { beside, propose, type Proposing, strike } from "./proposing";

const cells = (row: Node) => [...row.content.content];

/** How many cells two rows have in common at one end. */
function common(a: Node[], b: Node[], fromEnd: boolean) {
  const most = Math.min(a.length, b.length);
  let n = 0;
  while (n < most) {
    const [x, y] = fromEnd
      ? [a[a.length - 1 - n], b[b.length - 1 - n]]
      : [a[n], b[n]];
    if (!x.eq(y)) break;
    n++;
  }
  return n;
}

/**
 * A table that got or lost columns next to each other, with only their cells
 * proposed. Every row changes at the same place, or it would not be a table.
 *
 * Null when anything else in the table changed as well.
 */
export function blendColumns(
  before: Node,
  after: Node,
  at: At,
  how: Proposing,
  own: boolean,
): Fragment | null {
  const old = [...before.content.content].map(cells);
  const fresh = [...after.content.content].map(cells);
  const width = old[0]?.length ?? 0;
  const newWidth = fresh[0]?.length ?? 0;
  if (
    old.length !== fresh.length ||
    width === newWidth ||
    old.some((row) => row.length !== width) ||
    fresh.some((row) => row.length !== newWidth)
  )
    return null;
  const each = (fromEnd: boolean) =>
    Math.min(...old.map((row, i) => common(row, fresh[i], fromEnd)));
  const narrow = Math.min(width, newWidth);
  const start = each(false);
  const end = Math.min(each(true), narrow - start);
  if (start + end < narrow) return null;

  const by = beside(how, [
    old[0][start - 1],
    old[0][start],
    old[0][width - end],
  ]);
  let from = at.after + 1;
  let to = at.out + 1;
  const rows: Node[] = [];
  for (const [i, row] of old.entries()) {
    const struck = row
      .slice(start, width - end)
      .map((cell) => strike(cell, by, how, own));
    const added = fresh[i]
      .slice(start, newWidth - end)
      .map((cell) => propose(cell, by, own));
    if ([...struck, ...added].includes(undefined)) return null;
    let newCell = from + 1;
    let outCell = to + 1;
    const kept: Node[] = [];
    const put = (cell: Node, was?: Node) => {
      if (was) {
        how.track.add(newCell, was.nodeSize, outCell);
        newCell += was.nodeSize;
      }
      outCell += cell.nodeSize;
      kept.push(cell);
    };
    for (const cell of row.slice(0, start)) put(cell, cell);
    for (const cell of struck) if (cell) put(cell);
    for (const [n, cell] of added.entries())
      if (cell) put(cell, fresh[i][start + n]);
    for (const cell of row.slice(width - end)) put(cell, cell);
    const made = before.child(i).copy(Fragment.fromArray(kept));
    rows.push(made);
    from += after.child(i).nodeSize;
    to += made.nodeSize;
  }
  return Fragment.fromArray(rows);
}
