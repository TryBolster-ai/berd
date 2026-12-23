import { Fragment, type Node, type NodeType } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import {
  cellAt,
  cellPos,
  columnsOf,
  type Lines,
  rowPos,
  rowsOf,
  type Span,
  type Spot,
  type TableAt,
} from "./grid";

/* Changing a table in small steps. Drawing it anew would be less code, but then the
   comments in it, and the carets of others, would lose their place.

   What goes to others is worked out by comparing rows and cells one by one, by where
   they are. A change in two places at once looks as if every cell between them was
   written anew, and what someone else types at that moment ends up in another cell. So a
   change that is needed in a second place is given back, to be made after this one. */

/** Changes a table in one place, and says what comes next. Both are one thing to undo. */
export type TableChange = (
  tr: Transaction,
  table: TableAt,
  // biome-ignore lint/suspicious/noConfusingVoidType: most changes have no second part
) => TableChange | undefined | void;

/** A new column beside columns with a width of their own gets this one. */
const NEW_WIDTH = 140;

const all = (count: number) => Array.from({ length: count }, (_, i) => i);
const inside = ({ from, to }: Span) => all(to - from + 1).map((i) => from + i);

/** The cells of the first row are headers, also when they do not look like it, because
    a table in Markdown has to have them. */
const keepHead: TableChange = (tr, table) => {
  const { tableHeader, tableCell } = tr.doc.type.schema.nodes;
  table.node.forEach((row, _offset, r) => {
    const type = r === 0 ? tableHeader : tableCell;
    row.forEach((cell, _o, column) => {
      if (cell.type !== type)
        tr.setNodeMarkup(cellPos(table, { row: r, column }), type, cell.attrs);
    });
  });
};

const emptyCell = (type: NodeType, like: Node, width: number | null) =>
  type.create(
    { colwidth: width === null ? null : [width], align: like.attrs.align },
    type.schema.nodes.paragraph.create(),
  );
const widthOf = (cell: Node): number | null => cell.attrs.colwidth?.[0] ?? null;

/** @param before the row they come in front of, or how many there are for the end */
export function insertRows(
  tr: Transaction,
  table: TableAt,
  before: number,
  count = 1,
): TableChange {
  const like = table.node.child(Math.max(0, before - 1));
  const { tableRow, tableCell } = tr.doc.type.schema.nodes;
  const row = () =>
    tableRow.create(
      null,
      like.children.map((cell) => emptyCell(tableCell, cell, widthOf(cell))),
    );
  tr.insert(rowPos(table, before), all(count).map(row));
  return keepHead;
}

export function insertColumns(
  tr: Transaction,
  table: TableAt,
  before: number,
  count = 1,
) {
  for (const row of all(rowsOf(table)).reverse()) {
    const like = table.node.child(row).child(Math.max(0, before - 1));
    const width = widthOf(like) === null ? null : NEW_WIDTH;
    tr.insert(
      cellPos(table, { row, column: before }),
      all(count).map(() => emptyCell(like.type, like, width)),
    );
  }
}

export const insertLines = (
  tr: Transaction,
  table: TableAt,
  axis: Lines["axis"],
  before: number,
  count = 1,
): TableChange | undefined =>
  axis === "row"
    ? insertRows(tr, table, before, count)
    : void insertColumns(tr, table, before, count);

/** Without its last row or column a table is gone. An empty line is left there. */
export function deleteLines(
  tr: Transaction,
  table: TableAt,
  lines: Lines,
): TableChange | undefined {
  const { axis, from, to } = lines;
  const count = axis === "row" ? rowsOf(table) : columnsOf(table);
  if (to - from + 1 >= count) {
    deleteTable(tr, table);
    return undefined;
  }
  if (axis === "row") tr.delete(rowPos(table, from), rowPos(table, to + 1));
  else
    for (const row of all(rowsOf(table)).reverse())
      tr.delete(
        cellPos(table, { row, column: from }),
        cellPos(table, { row, column: to + 1 }),
      );
  return keepHead;
}

export function deleteTable(tr: Transaction, table: TableAt) {
  const { paragraph } = tr.doc.type.schema.nodes;
  const { pos, node } = table;
  tr.replaceWith(
    pos,
    pos + node.nodeSize,
    paragraph.create({ indent: node.attrs.indent }),
  );
  tr.setSelection(TextSelection.create(tr.doc, pos + 1));
}

/** A copy without the ids of its blocks, as each id is there once. */
const copyOf = (node: Node): Node => {
  if (node.isText) return node;
  const attrs =
    "blockId" in node.attrs ? { ...node.attrs, blockId: null } : node.attrs;
  return node.type.create(attrs, node.children.map(copyOf), node.marks);
};

function putCopies(
  tr: Transaction,
  table: TableAt,
  { axis, from, to }: Lines,
  before: number,
) {
  if (axis === "row")
    tr.insert(
      rowPos(table, before),
      inside({ from, to }).map((r) => copyOf(table.node.child(r))),
    );
  else
    for (const row of all(rowsOf(table)).reverse())
      tr.insert(
        cellPos(table, { row, column: before }),
        inside({ from, to }).map((c) => copyOf(table.node.child(row).child(c))),
      );
}

/** Moves lines in front of another one. They are there twice before the old ones go, so
    that nothing is lost when the connection breaks in between. */
export function moveLines(
  tr: Transaction,
  table: TableAt,
  lines: Lines,
  before: number,
): TableChange | undefined {
  const { axis, from, to } = lines;
  if (before >= from && before <= to + 1) return undefined;
  putCopies(tr, table, lines, before);
  const by = before < from ? to - from + 1 : 0;
  return (next, longer) =>
    deleteLines(next, longer, { axis, from: from + by, to: to + by });
}

/** Puts copies right behind the lines. */
export function duplicateLines(
  tr: Transaction,
  table: TableAt,
  lines: Lines,
): TableChange {
  putCopies(tr, table, lines, lines.to + 1);
  return keepHead;
}

/** Calls `change` for each cell, from the last to the first, so that what it does never
    moves a cell that is still to come. */
function eachCell(
  table: TableAt,
  rows: Span,
  columns: Span,
  change: (cell: Node, pos: number, spot: Spot) => void,
) {
  for (const row of inside(rows).reverse())
    for (const column of inside(columns).reverse()) {
      const cell = cellAt(table, { row, column });
      if (cell) change(cell, cellPos(table, { row, column }), { row, column });
    }
}

/** What the cells hold. The text in a cell starts two places behind it. */
export function writeCells(
  tr: Transaction,
  table: TableAt,
  rows: Span,
  columns: Span,
  content: (spot: Spot) => Fragment,
) {
  eachCell(table, rows, columns, (cell, pos, spot) => {
    const line = cell.child(0);
    const next = content(spot);
    if (!line.content.eq(next))
      tr.replaceWith(pos + 2, pos + 2 + line.content.size, next);
  });
}
export const clearCells = (
  tr: Transaction,
  table: TableAt,
  rows: Span,
  columns: Span,
) => writeCells(tr, table, rows, columns, () => Fragment.empty);

export function setCells(
  tr: Transaction,
  table: TableAt,
  rows: Span,
  columns: Span,
  attrs: Record<string, unknown>,
) {
  eachCell(table, rows, columns, (cell, pos) =>
    tr.setNodeMarkup(pos, undefined, { ...cell.attrs, ...attrs }),
  );
}

export const widthsOf = (table: TableAt): (number | null)[] =>
  table.node.firstChild?.children.map(widthOf) ?? [];

/** Null gives a column its share of the page. Every cell keeps the width, as the editor
    expects it. */
export function setWidths(
  tr: Transaction,
  table: TableAt,
  widths: (number | null)[],
) {
  widths.forEach((width, column) => {
    table.node.forEach((line, _offset, row) => {
      const cell = line.maybeChild(column);
      if (cell && widthOf(cell) !== width)
        tr.setNodeMarkup(cellPos(table, { row, column }), undefined, {
          ...cell.attrs,
          colwidth: width === null ? null : [width],
        });
    });
  });
}

/**
 * Puts rows in another order. Those before the first and after the last one that moves
 * stay as they are, with the carets in them.
 *
 * @param order the rows from `from` on, by where they are now
 */
export function reorderRows(
  tr: Transaction,
  table: TableAt,
  from: number,
  order: number[],
): TableChange | undefined {
  const moves = order.map((row, i) => row !== from + i);
  const [first, last] = [moves.indexOf(true), moves.lastIndexOf(true)];
  if (first < 0) return undefined;
  tr.insert(
    rowPos(table, from + first),
    order.slice(first, last + 1).map((row) => copyOf(table.node.child(row))),
  );
  const count = last - first + 1;
  return (next, longer) =>
    deleteLines(next, longer, {
      axis: "row",
      from: from + first + count,
      to: from + last + count,
    });
}

/** Whether nothing is written in any of these cells. */
export function isBlank(table: TableAt, { axis, from, to }: Lines): boolean {
  const [rows, columns] =
    axis === "row"
      ? [
          { from, to },
          { from: 0, to: columnsOf(table) - 1 },
        ]
      : [
          { from: 0, to: rowsOf(table) - 1 },
          { from, to },
        ];
  let blank = true;
  eachCell(table, rows, columns, (cell) => {
    if (cell.child(0).content.size > 0) blank = false;
  });
  return blank;
}
