import { blocksOf, cellsOf, isTable, putIn, tableAt } from "./blocks.js";
import {
  addPieces,
  lettersOf,
  piecesOf,
  rangesOf,
  rewriteWords,
} from "./letters.js";
import { colorOf, dressParagraph } from "./look.js";
import { readMarks } from "./marks.js";

/* Steps for tables. Rows and columns are counted from 1, as they are at that moment. In a
   row with merged cells the cells are counted, as the agent saw them. */

/** Writes a cell. Lines become paragraphs, and those that were there keep their look. */
export function writeCell(cell, text) {
  const content = cell.GetContent();
  const lines = String(text ?? "").split(/\n|<br>/);
  const old = blocksOf(content).filter((block) => !isTable(block));
  for (const [i, line] of lines.entries()) {
    if (old[i]) {
      rewriteWords(old[i], line);
      continue;
    }
    const paragraph = Api.CreateParagraph();
    const like = old.at(-1);
    if (like?.GetStyle()) paragraph.SetStyle(like.GetStyle());
    if (like?.GetJc()) paragraph.SetJc(like.GetJc());
    paragraph.SetSpacingAfter(0, false);
    addPieces(paragraph, readMarks(line));
    content.Push(paragraph);
  }
  for (const block of old.slice(lines.length).reverse()) block.Delete();
}

/** Writes a cell that is new, so that it looks like the one beside or above it. */
export function writeLike(cell, text, like) {
  writeCell(cell, text);
  if (!like) return;
  const [model] = blocksOf(like.GetContent()).filter((one) => !isTable(one));
  const look = model && piecesOf(model)[0]?.piece.GetTextPr();
  for (const paragraph of blocksOf(cell.GetContent())) {
    if (model?.GetJc()) paragraph.SetJc(model.GetJc());
    if (!look) continue;
    for (const range of rangesOf(lettersOf(paragraph))) range.SetTextPr(look);
  }
}

/** @param number a cell of the row, from 1 */
export function cellAt(table, row, number) {
  const cell = cellsOf(table)[Number(row) - 1]?.[Number(number) - 1];
  if (!cell)
    throw new Error(
      `The table has no row ${row} with a column ${number}. It has ${table.GetRowsCount()} rows`,
    );
  return cell;
}

/** Whether it is a number that people compare with those above and below. A date is not. */
export function isAmount(text) {
  return /^[\s(+\-−]*(?:[$€£¥]|[A-Z]{2,3}\s)?\s*[\d.,'\s]*\d\s*(?:%|[$€£¥]|[A-Z]{3}|[kKmM])?\s*\)?$/.test(
    text,
  );
}

/** Rows or columns to take away, the last one first, so that the others keep their
    numbers. One that is named twice goes once: the second time it would be the next. */
export function eachOnce(wanted) {
  return [...new Set(wanted.map(Number))].sort((a, b) => b - a);
}

/** @param widths how the columns share the width of the table, in any unit */
export function setWidths(table, widths) {
  const sum = widths.reduce((all, one) => all + Number(one), 0);
  if (!(sum > 0)) throw new Error("The widths should be numbers like 50, 25");
  for (const cells of cellsOf(table)) {
    if (cells.length !== widths.length) continue;
    cells.forEach((cell, i) => {
      cell.SetWidth("percent", (100 * Number(widths[i])) / sum);
    });
  }
}

/** Bold, on grey, and again at the top of each page that the table goes on to. */
export function makeHeader(table) {
  const row = table.GetRow(0);
  row.SetTableHeader(true);
  for (const cell of cellsOf(table)[0]) {
    cell.SetShd("clear", 242, 242, 242, false);
    dressCell(cell, { bold: true });
  }
}

export function dressCell(cell, { fill, ...look }) {
  if (fill !== undefined) {
    if (fill === "none") cell.SetShd("nil", 0, 0, 0, true);
    else {
      const { r, g, b } = colorOf(fill);
      cell.SetShd("clear", r, g, b, false);
    }
  }
  for (const paragraph of blocksOf(cell.GetContent())) {
    if (isTable(paragraph)) continue;
    dressParagraph(paragraph, look);
    dressLetters(lettersOf(paragraph), look);
  }
}

/** Lines around the cells. */
export function drawLines(table) {
  const grid = Api.GetDocument()
    .GetAllStyles()
    .find((style) => /^table grid$/i.test(style.GetName()));
  if (grid) return table.SetStyle(grid);
  // The files that HQ makes have no style with lines, and a table without looks lost.
  for (const side of ["Top", "Bottom", "Left", "Right", "InsideH", "InsideV"])
    table[`SetTableBorder${side}`]("single", 4, 0, 191, 191, 191);
}

/** Which columns have nothing but numbers. */
export function amountsIn(rows, header) {
  const count = Math.max(...rows.map((row) => row.length));
  return Array.from({ length: count }, (_, c) => {
    const below = rows.slice(header ? 1 : 0).map((row) => String(row[c] ?? ""));
    return (
      below.some((text) => text.trim()) &&
      below.every((text) => !text.trim() || isAmount(text))
    );
  });
}

export const TABLES = {
  addTable: {
    run: ({ rows, after, header = true, widths }) => {
      const lines = rows.map((row) => (Array.isArray(row) ? row : [row]));
      const count = Math.max(...lines.map((row) => row.length));
      if (count < 1) throw new Error("The table has no cells");
      const table = Api.CreateTable(count, lines.length);
      // Two tables without a line between them become one, and a document cannot end with
      // one. The rest is done when it has its place: the editor cannot look up letters
      // that are nowhere.
      putIn(after, [table, Api.CreateParagraph()]);
      table.SetWidth("percent", 100);
      table.SetTableCellMarginTop(60);
      table.SetTableCellMarginBottom(60);
      drawLines(table);
      const isRight = amountsIn(lines, header);
      cellsOf(table).forEach((cells, r) => {
        cells.forEach((cell, c) => {
          const [paragraph] = blocksOf(cell.GetContent());
          paragraph.SetSpacingAfter(0, false);
          if (isRight[c]) paragraph.SetJc("right");
          writeCell(cell, lines[r][c]);
        });
      });
      if (widths) setWidths(table, widths);
      if (header) makeHeader(table);
      return `Added a table with ${lines.length} rows.`;
    },
  },

  fillTable: {
    run: ({ table: number, cells }) => {
      const table = tableAt(number);
      for (const { row, column, text } of cells)
        writeCell(cellAt(table, row, column), text);
      return `Filled in ${cells.length === 1 ? "a cell" : `${cells.length} cells`}.`;
    },
  },

  addRows: {
    run: ({ table: number, rows, after }) => {
      const table = tableAt(number);
      let at = after === undefined ? table.GetRowsCount() : Number(after);
      if (!(at >= 0 && at <= table.GetRowsCount()))
        throw new Error(`The table has no row ${after}`);
      for (const texts of rows) {
        // Below the heading, a row should look like the others and not like the heading.
        const isBefore = at <= 1 && at < table.GetRowsCount();
        const near = isBefore ? at + 1 : at;
        table.AddRow(cellAt(table, near, 1), isBefore);
        const all = cellsOf(table);
        const models = all[isBefore ? at + 1 : at - 1];
        if (all[at].length < texts.length)
          throw new Error(
            `A row of this table has ${all[at].length} cells, and "${texts.join(" | ")}" has more`,
          );
        all[at].forEach((cell, c) => {
          writeLike(cell, texts[c], models[c]);
        });
        at++;
      }
      return `Added ${rows.length === 1 ? "a row" : `${rows.length} rows`}.`;
    },
  },

  addColumns: {
    run: ({ table: number, columns, after }) => {
      const table = tableAt(number);
      const count = Math.max(...cellsOf(table).map((cells) => cells.length));
      let at = after === undefined ? count : Number(after);
      for (const texts of columns) {
        const isFirst = at === 0;
        const row = cellsOf(table).findIndex((cells) => cells.length >= at);
        table.AddColumn(cellAt(table, row + 1, isFirst ? 1 : at), isFirst);
        cellsOf(table).forEach((cells, r) => {
          if (cells[at])
            writeLike(cells[at], texts[r], cells[isFirst ? 1 : at - 1]);
        });
        at++;
      }
      return `Added ${columns.length === 1 ? "a column" : `${columns.length} columns`}.`;
    },
  },

  removeRows: {
    run: ({ table: number, rows }) => {
      const table = tableAt(number);
      const wanted = eachOnce(rows);
      if (wanted.length >= table.GetRowsCount())
        throw new Error("Use delete to take away a whole table");
      const cells = wanted.map((row) => cellAt(table, row, 1));
      for (const cell of cells) table.RemoveRow(cell);
      return `Took away ${wanted.length === 1 ? "a row" : `${wanted.length} rows`}.`;
    },
  },

  removeColumns: {
    run: ({ table: number, columns }) => {
      const table = tableAt(number);
      const wanted = eachOnce(columns);
      const widest = cellsOf(table).reduce(
        (best, cells, r) =>
          cells.length > best.count
            ? { count: cells.length, row: r + 1 }
            : best,
        { count: 0, row: 1 },
      );
      if (wanted.length >= widest.count)
        throw new Error("Use delete to take away a whole table");
      // The editor would take away the whole cell, with what it says about the others.
      const merged = cellsOf(table).findIndex(
        (cells) => cells.length < widest.count,
      );
      if (merged >= 0)
        return `The columns are still there: in row ${merged + 1} some are merged.`;
      for (const column of wanted)
        table.RemoveColumn(cellAt(table, widest.row, column));
      return `Took away ${wanted.length === 1 ? "a column" : `${wanted.length} columns`}.`;
    },
  },

  formatTable: {
    run: ({ table: number, rows, columns, look, widths, header }) => {
      const table = tableAt(number);
      if (header === true) makeHeader(table);
      if (header === false) table.GetRow(0).SetTableHeader(false);
      if (widths) setWidths(table, widths);
      if (look)
        cellsOf(table).forEach((cells, r) => {
          if (rows && !rows.map(Number).includes(r + 1)) return;
          cells.forEach((cell, c) => {
            if (!columns || columns.map(Number).includes(c + 1))
              dressCell(cell, look);
          });
        });
      return "Changed how the table looks.";
    },
  },
};
