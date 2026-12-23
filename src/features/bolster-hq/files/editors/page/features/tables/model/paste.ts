import { Fragment, type Schema, type Slice } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { insertColumns, insertRows, writeCells } from "./change";
import {
  cellPos,
  columnsOf,
  rowsOf,
  type Span,
  type TableAt,
  tableById,
} from "./grid";
import { wordsOf } from "./words";

/** Cells that were copied here or in a spreadsheet, as what each of them holds. Null
    for anything else, also for words that were copied out of one cell. */
export function cellsIn(slice: Slice): Fragment[][] | null {
  let { content, openStart } = slice;
  while (
    content.childCount === 1 &&
    content.firstChild &&
    (openStart > 0 || content.firstChild.type.name === "table")
  ) {
    openStart -= 1;
    content = content.firstChild.content;
  }
  const kind = content.firstChild?.type.spec.tableRole;
  const cells = (from: Fragment) =>
    from.content.map((cell) => cell.firstChild?.content ?? Fragment.empty);
  if (kind === "cell" || kind === "header_cell") return [cells(content)];
  return kind === "row"
    ? content.content.map((row) => cells(row.content))
    : null;
}

/**
 * Anything else as one line of text, with breaks in it, because a cell holds a single
 * paragraph. A picture or a card has no place in a cell and is left out.
 */
export function lineIn(slice: Slice, schema: Schema): Fragment | null {
  const lines: Fragment[] = [];
  let isWhole = true;
  slice.content.descendants((node) => {
    if (node.type.spec.tableRole === "row") {
      const text = node.children.map(wordsOf).join(" ").trim();
      if (text) lines.push(Fragment.from(schema.text(text)));
      isWhole = false;
      return false;
    }
    if (node.isTextblock) lines.push(node.content);
    if (node.isBlock && !node.isTextblock) isWhole = false;
    return !node.isTextblock;
  });
  // One paragraph or a few words go in as they are.
  if (isWhole && lines.length < 2) return null;
  return lines
    .filter((line) => line.size > 0)
    .reduce(
      (joined, line) =>
        joined.size
          ? joined.addToEnd(schema.nodes.hardBreak.create()).append(line)
          : line,
      Fragment.empty,
    );
}

/**
 * Writes cells from the first selected cell on. The table grows when they do not fit,
 * and one cell fills everything that is selected.
 */
export function putCells(
  tr: Transaction,
  table: TableAt,
  area: { rows: Span; columns: Span },
  cells: Fragment[][],
) {
  const high = Math.max(cells.length, 1);
  const wide = Math.max(1, ...cells.map((row) => row.length));
  const isOne = high === 1 && wide === 1;
  const rows = isOne
    ? area.rows
    : { from: area.rows.from, to: area.rows.from + high - 1 };
  const columns = isOne
    ? area.columns
    : { from: area.columns.from, to: area.columns.from + wide - 1 };

  const id = table.node.attrs.blockId as string;
  const missing = {
    rows: rows.to + 1 - rowsOf(table),
    columns: columns.to + 1 - columnsOf(table),
  };
  if (missing.rows > 0) insertRows(tr, table, rowsOf(table), missing.rows);
  const longer = tableById(tr.doc, id) ?? table;
  if (missing.columns > 0)
    insertColumns(tr, longer, columnsOf(longer), missing.columns);

  const larger = tableById(tr.doc, id) ?? table;
  writeCells(
    tr,
    larger,
    rows,
    columns,
    ({ row, column }) =>
      cells[isOne ? 0 : row - rows.from]?.[isOne ? 0 : column - columns.from] ??
      Fragment.empty,
  );
  const written = tableById(tr.doc, id);
  if (!written) return;
  tr.setSelection(
    CellSelection.create(
      tr.doc,
      cellPos(written, { row: rows.from, column: columns.from }),
      cellPos(written, { row: rows.to, column: columns.to }),
    ),
  );
}
