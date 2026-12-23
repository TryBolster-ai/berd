import type { Node } from "@tiptap/pm/model";
import { hasHeaderRow, type TableAt } from "./grid";
import { wordsOf } from "./words";

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/** "$1,200.50" and "45 %" count as numbers, and "3 rooms" does not. */
export function numberIn(text: string): number | null {
  const bare = text.replace(/[\s,$€£¥%]/g, "");
  return /^\(?[-+]?(\d+\.?\d*|\.\d+)\)?$/.test(bare)
    ? Number(bare.replace(/^\((.*)\)$/, "-$1"))
    : null;
}

function compare(a: string, b: string): number {
  const [x, y] = [numberIn(a), numberIn(b)];
  return x !== null && y !== null ? x - y : collator.compare(a, b);
}

/** The order of the rows by one column, once. The names of the columns stay on top and
    empty cells go last, whichever way it is sorted. */
export function sortedBy(table: TableAt, column: number, down: boolean) {
  const from = hasHeaderRow(table) ? 1 : 0;
  const rows: { row: number; text: string }[] = [];
  table.node.forEach((line: Node, _offset, row) => {
    if (row >= from)
      rows.push({ row, text: wordsOf(line.child(column)).trim() });
  });
  rows.sort((a, b) => {
    if (!a.text || !b.text) return Number(!a.text) - Number(!b.text);
    return (down ? -1 : 1) * compare(a.text, b.text);
  });
  return { from, order: rows.map((r) => r.row) };
}
