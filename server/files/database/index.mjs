import { createPages } from "../pages.mjs";
import { createTree } from "../tree.mjs";
import { createCells } from "./cells.mjs";
import { createLoader } from "./load.mjs";
import { createRows } from "./rows.mjs";
import { toMarkdown, toWords } from "./shared/index.mjs";
import { createStore } from "./store.mjs";
import { createStructure } from "./structure.mjs";

/* Search follows when there is a pause, because every change reads all rows. */
const INDEX_AFTER_MS = 1_500;

/**
 * Databases: files whose pages are rows with columns.
 *
 * A browser never sends a whole database or row back. It sends what someone did, such
 * as "this cell is 12 now", which is checked and carried out on what is there by then.
 * So two people who change different cells, columns or views at the same moment both
 * keep their change.
 */
export function createDatabases({ announce, ...parts }) {
  const { db, lookup, search, pages, content, now } = parts;
  /* Makes and trashes rows like any page, without telling every browser about each of
     five hundred. One message follows when all are done. */
  const silent = { ...parts, announce: async () => {} };
  const quietTree = createTree(silent);
  const quiet = {
    tree: quietTree,
    pages: createPages({ ...silent, tree: quietTree }),
  };

  const loader = createLoader({ db, lookup });
  const store = createStore({ tree: quietTree, now });
  const cells = createCells({ db, loader, store, announce });
  const rows = createRows({
    db,
    loader,
    store,
    cells,
    quiet,
    pages,
    content,
    announce,
  });
  const structure = createStructure({ db, loader, store });

  const waiting = new Map();
  const index = async (databaseId) => {
    clearTimeout(waiting.get(databaseId));
    waiting.delete(databaseId);
    const world = await loader.world(null, databaseId);
    const found = world.databases.get(databaseId);
    if (found)
      await search.index(databaseId, toWords(found.columns, found.rows, world));
  };
  const indexSoon = (databaseId) => {
    clearTimeout(waiting.get(databaseId));
    const timer = setTimeout(
      () =>
        index(databaseId).catch((err) =>
          console.error("[files] search of", databaseId, err.message),
        ),
      INDEX_AFTER_MS,
    );
    timer.unref?.();
    waiting.set(databaseId, timer);
  };
  /** Search follows each change that went well. */
  const thenIndex =
    (work) =>
    async (userId, databaseId, ...rest) => {
      const out = await work(userId, databaseId, ...rest);
      indexSoon(databaseId);
      return out;
    };

  return {
    loader,
    addRows: thenIndex(rows.add),
    changeRows: thenIndex(cells.change),
    duplicateRows: thenIndex(rows.duplicate),
    trashRows: thenIndex(rows.trash),

    changeStructure: thenIndex(async (userId, databaseId, changes) => {
      const done = await structure.change(userId, databaseId, changes);
      for (const id of done.databases) await announce(id, { tree: done.rows });
      return done.databases;
    }),

    /** The same as a table for everyone who can open it: without rows that are for fewer
        people, and without what is in other databases. */
    async openMarkdown(databaseId) {
      const world = await loader.world(null, databaseId);
      const { columns, rows: list } = world.databases.get(databaseId);
      return toMarkdown(columns, list, world);
    },

    /** All its rows as a table, as this person sees them. */
    async markdown(userId, databaseId) {
      const { file } = await loader.open(userId, databaseId);
      const world = await loader.world(userId, file.id);
      const { columns, rows: list } = world.databases.get(file.id);
      return toMarkdown(columns, list, world);
    },

    /** Finishes what waits for a pause, before the server stops. */
    async flush() {
      for (const id of [...waiting.keys()]) await index(id);
    },
  };
}
