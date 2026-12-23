import type { Node, ResolvedPos } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { blockById } from "../../inline/common/blocks";

/* Where things are in a table. Cells are never merged, so a row and a column are enough
   to say which one is meant. */

export interface TableAt {
  node: Node;
  pos: number;
}
export interface Spot {
  row: number;
  column: number;
}
/** Some rows or columns next to each other. `to` is the last one. */
export interface Span {
  from: number;
  to: number;
}
export type Axis = "row" | "column";
export interface Lines extends Span {
  axis: Axis;
}

export const rowsOf = ({ node }: TableAt) => node.childCount;
export const columnsOf = ({ node }: TableAt) =>
  node.firstChild?.childCount ?? 0;
export const countOf = (table: TableAt, axis: Axis) =>
  axis === "row" ? rowsOf(table) : columnsOf(table);

export const tableById = (doc: Node, id: string): TableAt | null => {
  const found = blockById(doc, id);
  return found?.node.type.name === "table" ? found : null;
};

export function tableAround(
  $pos: ResolvedPos,
): (TableAt & { spot: Spot }) | null {
  for (let depth = $pos.depth; depth > 0; depth--)
    if ($pos.node(depth).type.name === "table")
      return {
        node: $pos.node(depth),
        pos: $pos.before(depth),
        spot: { row: $pos.index(depth), column: $pos.index(depth + 1) },
      };
  return null;
}

/** Where a row starts. One past the last is the end of the table. */
export function rowPos({ node, pos }: TableAt, row: number): number {
  let at = pos + 1;
  for (let i = 0; i < row; i++) at += node.child(i).nodeSize;
  return at;
}
/** Where a cell starts. One past the last is the end of the row. */
export function cellPos(table: TableAt, { row, column }: Spot): number {
  const line = table.node.child(row);
  let at = rowPos(table, row) + 1;
  for (let i = 0; i < column; i++) at += line.child(i).nodeSize;
  return at;
}
export const cellAt = ({ node }: TableAt, { row, column }: Spot) =>
  node.maybeChild(row)?.maybeChild(column) ?? null;

/** The rows and columns that are selected, or those of the caret. */
export function chosenArea({ selection }: Pick<EditorState, "selection">): {
  table: TableAt;
  rows: Span;
  columns: Span;
} | null {
  const isCells = selection instanceof CellSelection;
  // The places of a cell selection are in front of its cells.
  const from = tableAround(isCells ? selection.$anchorCell : selection.$from);
  if (!from) return null;
  const to = isCells ? tableAround(selection.$headCell) : from;
  if (!to || to.pos !== from.pos) return null;
  const span = (axis: Axis): Span => ({
    from: Math.min(from.spot[axis], to.spot[axis]),
    to: Math.max(from.spot[axis], to.spot[axis]),
  });
  return {
    table: { node: from.node, pos: from.pos },
    rows: span("row"),
    columns: span("column"),
  };
}

/** The whole rows or columns of this table that are selected. */
export function selectedLines(
  state: Pick<EditorState, "selection">,
  id: string,
  axis: Axis,
): Lines | null {
  const { selection } = state;
  const area = chosenArea(state);
  if (!(selection instanceof CellSelection)) return null;
  if (area?.table.node.attrs.blockId !== id) return null;
  const isWhole =
    axis === "row" ? selection.isRowSelection() : selection.isColSelection();
  return isWhole
    ? { axis, ...area[axis === "row" ? "rows" : "columns"] }
    : null;
}

/** Selects whole rows or columns. */
export function selectLines(doc: Node, table: TableAt, lines: Lines) {
  const last = countOf(table, lines.axis === "row" ? "column" : "row") - 1;
  const corner = (line: number, across: number): Spot =>
    lines.axis === "row"
      ? { row: line, column: across }
      : { row: across, column: line };
  return CellSelection.create(
    doc,
    cellPos(table, corner(lines.from, 0)),
    cellPos(table, corner(lines.to, last)),
  );
}

/** The first row names the columns, unless someone turned that off. */
export const hasHeaderRow = ({ node }: TableAt) =>
  node.attrs.headerRow !== false && node.attrs.headerRow !== "false";
export const hasHeaderColumn = ({ node }: TableAt) =>
  Boolean(node.attrs.headerColumn);
