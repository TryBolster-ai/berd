import type { NewRow } from "../database/api";
import { newRowsOf } from "../database/io/fromCells";
import {
  type Column,
  type DatabaseProps,
  newId,
  readCsv,
} from "../database/model";
import type { Item } from "./plan";

/* Notion writes a database as a table of text, beside one page for each row that has
   something in it. This puts the two together again: what the columns are, what each row
   says, and which page is which row. */

export interface ImportedRow {
  /** Its page in the export. Without one there is only what the table says. */
  page: Item | null;
  row: NewRow;
}

/** A column that points to other files, which only have ids at the end. */
export interface LinkColumn {
  id: string;
  name: string;
  /** The database whose rows it points to, or null for any files. */
  to: Item | null;
  /** The column it stood in front of. */
  before?: string;
  /** What each row points to. */
  cells: Item[][];
}

export interface ImportedTable {
  props: DatabaseProps;
  rows: ImportedRow[];
  links: LinkColumn[];
  /** As they are called in the export, to know them again in the pages. */
  names: string[];
}

type Find = (href: string) => Item | null;

/** `Paint (../Tasks/Paint.md)`, with brackets in the address if they come in pairs. */
const NAMED = /(.+?) \(((?:[^()\s]|\([^()\s]*\))+)\)(?:, *|$)/gy;

/** The named links a cell consists of, or null when there is something else in it. */
function namedLinks(cell: string) {
  const found = [...cell.matchAll(NAMED)];
  const length = found.reduce((sum, [all]) => sum + all.length, 0);
  const isLink = ([, , href]: RegExpExecArray) => /[/.]/.test(href);
  return found.length > 0 && length === cell.length && found.every(isLink)
    ? found.map(([, name, href]) => ({ name, href }))
    : null;
}

/** The files a cell points to, or null when any part of it is something else. */
function filesIn(cell: string, find: Find) {
  const hrefs = namedLinks(cell)?.map((l) => l.href) ?? cell.split(/, */);
  const files = hrefs.map(find);
  return files.every((f): f is Item => f !== null) ? files : null;
}

/** Null unless everything in the column points to files of this export. */
function linksOf(cells: string[], find: Find) {
  if (!cells.some(Boolean)) return null;
  const found = cells.map((c) => (c ? filesIn(c, find) : []));
  return found.every((f): f is Item[] => f !== null) ? found : null;
}

const sameDatabase = (cells: Item[][]) => {
  const homes = new Set(
    cells.flat().map((i) => (i.kind === "page" ? i.parent : null)),
  );
  const [home] = homes;
  return homes.size === 1 && home?.kind === "database" ? home : null;
};

/** The name without what cannot be in the name of a file. */
const bare = (name: string) =>
  name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || "untitled";

/** Finds the page of each row by its name, which is cut off when it is long. Rows with
    the same name take the pages in turn. */
function pagesOf(titles: string[], pages: Item[]) {
  const left = new Set(pages);
  const take = (fits: (page: string) => boolean) => {
    for (const page of left)
      if (fits(bare(page.title))) {
        left.delete(page);
        return page;
      }
    return null;
  };
  const names = titles.map(bare);
  const exact = names.map((name) => take((page) => page === name));
  return names.map(
    (name, i) =>
      exact[i] ??
      take((page) => page.length >= CUT_FROM && name.startsWith(page)),
  );
}
/** No name shorter than this was cut off. */
const CUT_FROM = 20;

/**
 * @param pages those inside the database
 * @param find the file an address in the table leads to
 */
export function readTable(
  text: string,
  { pages, find }: { pages: Item[]; find: Find },
): ImportedTable {
  const [names = [], ...all] = readCsv(text).map((r) => r.map((c) => c.trim()));
  const body = all.filter((r) => r.some(Boolean));
  const links: (LinkColumn & { at: number })[] = [];
  const kept: number[] = [];
  for (const [i, name] of names.entries()) {
    const cells =
      i > 0 &&
      linksOf(
        body.map((r) => r[i] ?? ""),
        find,
      );
    if (cells)
      links.push({ id: newId(), name, to: sameDatabase(cells), cells, at: i });
    else kept.push(i);
  }
  /** Links to what is not in the export say only what they are called. */
  const said = (cell = "") =>
    namedLinks(cell)
      ?.map((l) => l.name)
      .join(", ") ?? cell;
  const cells = body.map((r) => {
    const row = kept.map((i) => said(r[i]));
    // A row that says nothing would be left out, and the others would move up.
    return row.some(Boolean) ? row : ["Untitled"];
  });
  const { props, rows } = newRowsOf([kept.map((i) => names[i]), ...cells]);
  for (const link of links) {
    const next = kept.findIndex((i) => i > link.at);
    if (next > 0) link.before = props.columns[next]?.id;
  }
  const found = pagesOf(
    rows.map((r) => r.title ?? ""),
    pages,
  );
  return {
    props,
    links,
    names,
    rows: rows.map((row, i) => ({
      page: found[i],
      row: { ...row, position: i + 1 },
    })),
  };
}

/** The column, once the files it points to are there. */
export const columnOf = (
  { id, name, to }: LinkColumn,
  idOf: (item: Item) => string | undefined,
): Column => ({
  id,
  name,
  ...(to ? { type: "relation", databaseId: idOf(to) } : { type: "files" }),
});

/** A page repeats what its row says, below its name. In HQ that is above the text
    already. */
export function withoutValues(markdown: string, names: string[]) {
  const known = new Set(names);
  const lines = markdown.split("\n");
  const isValue = (line: string) => known.has(line.split(":", 1)[0]);
  let at = 0;
  while (at < lines.length && lines[at].includes(":") && isValue(lines[at]))
    at++;
  return at ? lines.slice(at).join("\n").replace(/^\n+/, "") : markdown;
}
