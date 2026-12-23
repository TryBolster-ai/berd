import { createPages } from "../pages.mjs";
import { createTree } from "../tree.mjs";
import { createCells } from "./cells.mjs";
import { createConversion } from "./convert.mjs";
import { createGoBack } from "./goBack.mjs";
import { createLoader } from "./load.mjs";
import { createMomentPlan } from "./momentPlan.mjs";
import { createRows } from "./rows.mjs";
import { toMarkdown, toWords } from "./shared/index.mjs";
import { createSides } from "./sides.mjs";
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
  const { db, lookup, search, pages, copying, steps, brain } = parts;
  /* Makes rows like any page, without telling every browser about each of five hundred.
     One message follows when all are done. */
  const silent = { ...parts, announce: async () => {} };
  const quietPages = createPages({ ...silent, tree: createTree(silent) });

  const loader = createLoader({ db, lookup });
  const cells = createCells({ db, loader, steps, announce });
  const rows = createRows({
    db,
    loader,
    lookup,
    steps,
    cells,
    quietPages,
    pages,
    copying,
    brain,
    announce,
  });
  const sides = createSides({ loader });
  const conversion = createConversion({ loader });
  const structure = createStructure({ db, loader, steps, sides, conversion });
  const goBack = createGoBack({
    db,
    loader,
    lookup,
    steps,
    sides,
    planFor: createMomentPlan({ loader, lookup, conversion }),
    brain,
    announce,
  });

  const waiting = new Map();
  let isStopped = false;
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
    lookBack: goBack.look,
    putBack: thenIndex(goBack.putBack),

    changeStructure: thenIndex(async (userId, databaseId, changes) => {
      const done = await structure.change(userId, databaseId, changes);
      for (const id of done.databases) await announce(id, { tree: done.rows });
      return done;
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
      const table = toMarkdown(columns, list, world);
      // An agent would take an empty cell for the answer.
      return world.ranOut()
        ? `${table}\n\nSome formulas are left empty here: there was too much to work out.`
        : table;
    },

    /**
     * A row was made, renamed, moved, thrown away or shared as the page that it is.
     * Search finds a database by what its rows say, and used to go on showing everyone
     * the words of a row that was made private.
     *
     * @param id what the page is in, which may be no database
     * @param atOnce for who may see it, which cannot wait for a pause
     */
    async rowsChanged(id, { atOnce }) {
      const file = await db.queryOne("SELECT kind FROM hq_files WHERE id = ?", [
        id,
      ]);
      if (file?.kind !== "database") return;
      if (atOnce) await index(id);
      else indexSoon(id);
    },

    /**
     * A server that was killed left out what it was waiting with, and search went on
     * finding the old words until someone changed that database again. Nothing says
     * which ones, so it looks at every one, one after the other.
     */
    async recover() {
      const all = await db.queryAll(
        "SELECT id FROM hq_files WHERE kind = 'database' AND trashed_at IS NULL",
      );
      for (const { id } of all) if (!isStopped) await index(id);
    },

    /** Finishes what waits for a pause, before the server stops. */
    async flush() {
      isStopped = true;
      for (const id of [...waiting.keys()]) await index(id);
    },
  };
}
