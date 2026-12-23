import type { HqFile } from "../../../types";
import {
  type CellValue,
  type Column,
  isComputed,
  readCsv,
  type World,
  writeCsv,
} from "../../model";

/* Cells on the clipboard. Spreadsheets get plain text with tabs, and a table that keeps
   its shape in mail and documents. HQ reads back more than that: the values themselves,
   so that a person or a link is still one after it was pasted. */

const MARK = "data-hq-cells";

/** What HQ remembers of copied cells. */
interface Exact {
  columns: Pick<Column, "id" | "type">[];
  /** By row, then by column. */
  cells: CellValue[][];
}

export interface Copied {
  /** What the cells said. */
  text: string[][];
  exact: Exact | null;
}

const escaped = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** What goes on the clipboard, by its type. */
export function copyCells(
  rows: HqFile[],
  columns: Column[],
  world: World<HqFile>,
): Record<"text/plain" | "text/html", string> {
  const text = rows.map((r) => columns.map((c) => world.text(r, c)));
  const exact: Exact = {
    columns: columns.map(({ id, type }) => ({ id, type })),
    cells: rows.map((r) =>
      columns.map(
        (c) => (isComputed(c) ? null : world.value(r, c)) as CellValue,
      ),
    ),
  };
  const lines = text.map(
    (row) =>
      `<tr>${row.map((c) => `<td>${escaped(c).replace(/\n/g, "<br>")}</td>`).join("")}</tr>`,
  );
  return {
    "text/plain": writeCsv(text, { separator: "\t" }).replace(/\r\n/g, "\n"),
    "text/html": `<table ${MARK}="${escaped(JSON.stringify(exact))}">${lines.join("")}</table>`,
  };
}

/** Reads what was copied here, in Excel, in Sheets or anywhere else. */
export function readCells(plain: string, html: string): Copied | null {
  if (!plain.trim() && !html) return null;
  // Excel ends with a line break that is no row.
  const text = readCsv(plain.replace(/\r?\n$/, ""), "\t");
  return { text: text.length ? text : [[""]], exact: readExact(html) };
}

function readExact(html: string): Exact | null {
  if (!html.includes(MARK)) return null;
  const table = new DOMParser()
    .parseFromString(html, "text/html")
    .querySelector(`[${MARK}]`);
  try {
    const found = JSON.parse(table?.getAttribute(MARK) ?? "null") as Exact;
    return Array.isArray(found?.cells) && Array.isArray(found.columns)
      ? found
      : null;
  } catch {
    return null;
  }
}
