import { fileApi } from "../api";
import { databaseApi } from "../database/api";
import { today } from "../database/store/clock";
import type { FileAccess, HqFile } from "../types";
import { rewriteLinks, takeTitle } from "./links";
import { folderOf, type Item, type Plan } from "./plan";
import {
  columnOf,
  type ImportedRow,
  type ImportedTable,
  readTable,
  withoutValues,
} from "./tables";

/* Makes the files of a plan in HQ. Pages come first, from the top down, because
   everything else goes into one. Links are written with the keys of the plan and get
   the real ids at the end, when every file has one. So do the columns of a database
   that point to files or to rows. */

export interface Progress {
  done: number;
  all: number;
  /** What is being made now. */
  title: string;
}
export interface Outcome {
  /** What everything went into. */
  into: HqFile;
  made: number;
  failed: { title: string; why: string }[];
  /** They stopped it. What was made stays. */
  stopped: boolean;
}

/** Sends several at once, but not so many that the rest of HQ has to wait. */
const AT_ONCE = 4;
/** The server takes this many rows in one go. */
const ROWS_AT_ONCE = 1_000;

/** Runs `work` for each, in order of depth: nothing starts before its parent is
    there. */
async function eachLevel(items: Item[], work: (item: Item) => Promise<void>) {
  const depth = (item: Item): number =>
    item.parent ? depth(item.parent) + 1 : 0;
  const levels: Item[][] = [];
  for (const item of items) {
    const at = depth(item);
    levels[at] ??= [];
    levels[at].push(item);
  }
  for (const level of levels) await atOnce(level ?? [], work);
}
async function atOnce<T>(list: T[], work: (one: T) => Promise<void>) {
  const left = [...list];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let one = left.shift(); one; one = left.shift()) await work(one);
    }),
  );
}

export async function runImport(
  plan: Plan,
  {
    name,
    parentId = null,
    access,
    onProgress,
    signal,
  }: {
    /** Of the folder it all goes into, so that it is easy to find and to undo. */
    name: string;
    parentId?: string | null;
    access: FileAccess | null;
    onProgress: (progress: Progress) => void;
    signal: AbortSignal;
  },
): Promise<Outcome> {
  const into = await fileApi.create({
    kind: "folder",
    title: name,
    parentId,
    access,
  });
  const ids: Record<string, string> = {};
  const failed: Outcome["failed"] = [];
  /** Which page shows a picture or file, for those that are part of one. */
  const shownIn = new Map<Item, Item>();
  const linked: Item[] = [];
  const tables = new Map<Item, ImportedTable>();
  /** What the table says about the pages that are rows. */
  const rows = new Map<Item, ImportedRow>();
  /** The ids of all rows, with a page of their own or without. */
  const rowIds = new Map<ImportedRow, string>();
  let done = 0;

  const make = async (item: Item, work: () => Promise<HqFile>) => {
    if (signal.aborted) return;
    onProgress({ done, all: plan.items.length, title: item.title });
    try {
      ids[item.key] = (await work()).id;
    } catch (err) {
      if (!signal.aborted)
        failed.push({ title: item.path, why: (err as Error).message });
    }
    done++;
  };
  /** The nearest one that could be made. */
  const placeOf = (item: Item | null): string =>
    item ? (ids[item.key] ?? placeOf(item.parent)) : into.id;

  const readItem = async (item: Item) =>
    (await (item.entry as NonNullable<Item["entry"]>).read()).text();
  const finderFor = (item: Item) => (href: string) =>
    plan.find(href, folderOf(item.path));

  const makePage = async (item: Item) => {
    const { title, text } = takeTitle(await readItem(item), item.title);
    const row = rows.get(item);
    const names = item.parent && tables.get(item.parent)?.names;
    const links = rewriteLinks(
      row && names ? withoutValues(text, names) : text,
      finderFor(item),
    );
    for (const file of links.shown)
      if (!shownIn.has(file)) shownIn.set(file, item);
    if (links.text !== text) linked.push(item);
    const made = await fileApi.create({
      kind: "page",
      title: row?.row.title || title,
      parentId: placeOf(item.parent),
      markdown: links.text,
      ...(row && {
        position: row.row.position,
        props: { values: row.row.values },
      }),
    });
    if (row) rowIds.set(row, made.id);
    return made;
  };

  const makeDatabase = async (item: Item) => {
    const table = readTable(await readItem(item), {
      pages: plan.items.filter((i) => i.parent === item && i.kind === "page"),
      find: finderFor(item),
    });
    const file = await fileApi.create({
      kind: "database",
      title: item.title,
      parentId: placeOf(item.parent),
      props: { ...table.props },
    });
    tables.set(item, table);
    for (const [i, row] of table.rows.entries()) {
      if (!row.page) continue;
      rows.set(row.page, row);
      // What is in a cell belongs to that row, and is not one of its own.
      for (const one of table.links.flatMap((l) => l.cells[i]))
        if (one.kind === "file" && !shownIn.has(one))
          shownIn.set(one, row.page);
    }
    const others = table.rows.filter((r) => !r.page);
    for (let i = 0; i < others.length; i += ROWS_AT_ONCE) {
      const part = others.slice(i, i + ROWS_AT_ONCE);
      const made = await databaseApi.addRows(file.id, {
        rows: part.map((r) => r.row),
        today: today(),
      });
      const byPosition = new Map(made.map((f) => [f.position, f.id]));
      for (const row of part) {
        const id = byPosition.get(row.row.position as number);
        if (id) rowIds.set(row, id);
      }
    }
    return file;
  };

  /** Adds the columns that point to files, and what they say. */
  const connect = async (item: Item, { links, rows: all }: ImportedTable) => {
    const known = links.filter((l) => !l.to || ids[l.to.key]);
    if (known.length === 0) return;
    await databaseApi.change(
      ids[item.key],
      known.map((link) => ({
        do: "column.add",
        column: columnOf(link, (i) => ids[i.key]),
        before: link.before,
      })),
    );
    const edits = all.flatMap((row, i) => {
      const id = rowIds.get(row);
      const cells = known
        .map((l) => [l.id, l.cells[i].map((f) => ids[f.key]).filter(Boolean)])
        .filter(([, found]) => found.length > 0);
      return id && cells.length
        ? [{ id, values: Object.fromEntries(cells) }]
        : [];
    });
    for (let i = 0; i < edits.length; i += ROWS_AT_ONCE)
      await databaseApi.changeRows(
        ids[item.key],
        edits.slice(i, i + ROWS_AT_ONCE),
      );
  };

  const files = plan.items.filter((i) => i.kind === "file");
  await eachLevel(
    plan.items.filter((i) => i.kind !== "file"),
    (item) =>
      make(item, () =>
        item.kind === "page"
          ? makePage(item)
          : item.kind === "database"
            ? makeDatabase(item)
            : fileApi.create({
                kind: "folder",
                title: item.title,
                parentId: placeOf(item.parent),
              }),
      ),
  );
  await atOnce(files, (item) =>
    make(item, async () => {
      const page = shownIn.get(item);
      return fileApi.upload(
        await (item.entry as NonNullable<Item["entry"]>).read(),
        {
          name: item.title,
          parentId: placeOf(page ?? item.parent),
          ...(page && ids[page.key] && { inPage: "1" as const }),
        },
        { signal },
      );
    }),
  );
  // Also after a stop, so that what is there works.
  await atOnce(
    linked.filter((i) => ids[i.key]),
    async (item) => {
      await fileApi.repoint(ids[item.key], ids).catch((err: Error) => {
        failed.push({ title: item.path, why: err.message });
      });
    },
  );
  await atOnce(
    [...tables].filter(([item]) => ids[item.key]),
    async ([item, table]) => {
      await connect(item, table).catch((err: Error) => {
        failed.push({ title: item.path, why: err.message });
      });
    },
  );
  return {
    into,
    made: Object.keys(ids).length,
    failed,
    stopped: signal.aborted,
  };
}
