import {
  Fragment,
  type ResolvedPos,
  type Schema,
  Slice,
} from "@tiptap/pm/model";
import { all, isBlock } from "./dom";

/* Tables from other apps. A cell of a page holds one paragraph and is never merged with
   the next, so what was in a merged one stays in its first cell. */

const MOST_COLUMNS = 60;

/** Several lines in a cell become one paragraph with breaks. */
function flatten(cell: Element) {
  const doc = cell.ownerDocument;
  const line = doc.createElement("p");
  const walk = (from: Node) => {
    for (const child of [...from.childNodes]) {
      const starts = isBlock(child) && child.tagName !== "IMG";
      if (!starts) {
        line.append(child);
        continue;
      }
      if (line.hasChildNodes() && line.lastChild?.nodeName !== "BR")
        line.append(doc.createElement("br"));
      if (child.tagName === "LI") line.append("• ");
      walk(child);
      if (line.lastChild?.nodeName !== "BR")
        line.append(doc.createElement("br"));
    }
  };
  walk(cell);
  while (line.lastChild?.nodeName === "BR") line.lastChild.remove();
  for (const picture of all(line, "img")) picture.remove();
  cell.replaceChildren(line);
}

/** Gives a merged cell's place to empty cells, so that every row is as long. */
function unmerge(table: Element) {
  const rows = all(table, "tr").filter((r) => r.closest("table") === table);
  const filled: boolean[][] = [];
  rows.forEach((row, y) => {
    let x = 0;
    filled[y] ??= [];
    for (const cell of [...row.children]) {
      while (filled[y][x]) {
        cell.before(row.ownerDocument.createElement("td"));
        x += 1;
      }
      const wide = Math.min(Number(cell.getAttribute("colspan")) || 1, 50);
      const high = Math.min(Number(cell.getAttribute("rowspan")) || 1, 500);
      cell.removeAttribute("colspan");
      cell.removeAttribute("rowspan");
      for (let below = 1; below < high; below++)
        for (let i = 0; i < wide; i++) {
          filled[y + below] ??= [];
          filled[y + below][x + i] = true;
        }
      for (let i = 1; i < wide; i++)
        cell.after(row.ownerDocument.createElement("td"));
      x += wide;
    }
  });
  const width = Math.min(
    MOST_COLUMNS,
    Math.max(0, ...rows.map((r) => r.childElementCount)),
  );
  for (const row of rows) {
    while (row.childElementCount < width)
      row.append(row.ownerDocument.createElement("td"));
    while (row.childElementCount > width) row.lastElementChild?.remove();
  }
}

export function tidyTables(root: ParentNode) {
  // From the inside out, as a cell cannot hold a table.
  for (const table of all(root, "table").reverse()) {
    if (!table.querySelector("td, th")) {
      table.remove();
      continue;
    }
    for (const extra of all(table, "colgroup, caption")) extra.remove();
    const cells = all(table, "td, th").filter(
      (c) => c.closest("table") === table,
    );
    // Old websites and emails use a table of one cell to place things.
    if (cells.length === 1 || table.getAttribute("role") === "presentation") {
      table.replaceWith(...cells.flatMap((c) => [...c.childNodes]));
      continue;
    }
    unmerge(table);
    for (const cell of all(table, "td, th")) flatten(cell);
    const lines = all(table, "tr");
    if ([...lines[0].children].every((c) => c.tagName === "TH"))
      table.setAttribute("headerRow", "true");
    // More than one line, or a single line of headers would be both.
    if (
      lines.length > 1 &&
      lines.every((l) => l.firstElementChild?.tagName === "TH")
    )
      table.setAttribute("headerColumn", "true");
    table.removeAttribute("style");
  }
}

/** Cells as text, with a tab between them, as every spreadsheet copies them. Null when
    the text is no table. */
export function readCells(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (!lines.includes("\t")) return null;
  const rows: string[][] = [[]];
  // A cell with a line break or a tab in it is in quotes.
  const cell = /("(?:[^"]|"")*"|[^\t\n]*)(\t|\n|$)/y;
  while (cell.lastIndex < lines.length) {
    const found = cell.exec(lines);
    if (!found) return null;
    const [, raw, end] = found;
    rows[rows.length - 1].push(
      raw.startsWith('"') && raw.length > 1
        ? raw.slice(1, -1).replace(/""/g, '"')
        : raw,
    );
    if (end === "\n") rows.push([]);
    if (end === "\t" && cell.lastIndex === lines.length)
      rows[rows.length - 1].push("");
  }
  const width = Math.max(...rows.map((r) => r.length));
  // Code that is moved in with tabs is not a table.
  const isTable =
    width > 1 &&
    rows.every((r) => r.length === width) &&
    rows.some((r) => r[0] !== "");
  return isTable ? rows : null;
}

export function cellsSlice(rows: string[][], schema: Schema) {
  const { table, tableRow, tableCell, paragraph, hardBreak } = schema.nodes;
  const line = (text: string) =>
    paragraph.create(
      null,
      text
        .split("\n")
        .flatMap((part, i) => [
          ...(i ? [hardBreak.create()] : []),
          ...(part ? [schema.text(part)] : []),
        ]),
    );
  const made = table.create(
    null,
    rows.map((row) =>
      tableRow.create(
        null,
        row.map((text) => tableCell.create(null, line(text))),
      ),
    ),
  );
  return new Slice(Fragment.from(made), 0, 0);
}

export const isInCell = ($at: ResolvedPos) =>
  /^table(Cell|Header)$/.test($at.node(-1)?.type.name ?? "");

/** A cell holds one paragraph, so several that are pasted in one become one with
    breaks. */
export function fitCell(slice: Slice, $at: ResolvedPos): Slice {
  if (!isInCell($at)) return slice;
  const { hardBreak, paragraph } = $at.doc.type.schema.nodes;
  const lines: Fragment[] = [];
  let hasTable = false;
  slice.content.descendants((node) => {
    if (node.type.name === "table") hasTable = true;
    if (node.isTextblock) lines.push(node.content);
    return !node.isTextblock;
  });
  if (hasTable || lines.length < 2) return slice;
  const joined = lines.reduce((all, line) =>
    all.addToEnd(hardBreak.create()).append(line),
  );
  return new Slice(Fragment.from(paragraph.create(null, joined)), 1, 1);
}
