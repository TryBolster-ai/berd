import type { Node } from "@tiptap/pm/model";
import { writeCsv } from "../../../../../database/model";
import { nameOfMention } from "../../inline/mentions/mentions";
import { cellAt, type Span, type TableAt } from "./grid";

/** What is written in a cell, for other programs and to sort by. */
export const wordsOf = (cell: Node): string =>
  cell.textBetween(0, cell.content.size, "\n", (leaf) => {
    switch (leaf.type.name) {
      case "hardBreak":
        return "\n";
      case "mention":
        return nameOfMention(leaf.attrs);
      case "inlineMath":
        return leaf.attrs.latex;
      default:
        return "";
    }
  });

/** Cells as Excel and Sheets copy them: a tab between two, and in quotes when there is
    a tab or a line break in one. */
export const tabbed = (rows: string[][]): string =>
  writeCsv(rows, { separator: "\t" }).replace(/\r\n/g, "\n");

export function textOfCells(
  table: TableAt,
  rows: Span,
  columns: Span,
): string[][] {
  const lines: string[][] = [];
  for (let row = rows.from; row <= rows.to; row++) {
    const line: string[] = [];
    for (let column = columns.from; column <= columns.to; column++) {
      const cell = cellAt(table, { row, column });
      line.push(cell ? wordsOf(cell) : "");
    }
    lines.push(line);
  }
  return lines;
}
