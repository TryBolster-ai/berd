import { notFound } from "../errors.mjs";
import { logEvents } from "../events.mjs";
import { earlier, whenThere } from "./moment.mjs";
import { past } from "./past.mjs";

/** All that a row says, for the database it leaves. What happens to it elsewhere is in no
    step of that database. A row that was renamed or thrown away there used to come back
    with that name, or not at all. */
const allOf = (file) => ({
  title: file.title,
  icon: file.icon,
  position: file.position,
  trashed: Boolean(file.trashed_at),
  in: file.parent_id,
  values: { ...JSON.parse(file.props_json ?? "{}").values },
});

/**
 * Writes down what a change does to files: for people, in their history, and for rows of
 * a database also what was there before, see past.mjs. Everything that changes a file
 * besides what is written in it goes through here, whether someone does it in the
 * database or on the page of the row.
 */
export function createSteps({ now }) {
  const steps = {
    /**
     * @param around ids of what the files are in. The databases among them are kept from
     *   others until `tx` ends, so that their steps come one after the other
     * @param number of a step that open() began, when one thing someone does takes
     *   several transactions
     */
    async begin(tx, userId, around = [], { number = null } = {}) {
      const at = now();
      const held = new Map();
      const replaced = new Map();
      const events = [];

      const hold = async (ids) => {
        const more = [...new Set(ids)].filter((id) => id && !held.has(id));
        if (more.length === 0) return;
        const lock = number === null ? (tx.rowLock ?? "") : "";
        for (const file of await tx.queryAll(
          `SELECT * FROM hq_files WHERE id IN (${more.map(() => "?").join(",")}) AND kind = 'database' ORDER BY id${lock}`,
          more,
        ))
          held.set(file.id, file);
      };
      await hold(around);

      const step = {
        tx,
        userId,
        at,

        /** A database as a row of hq_files, kept from others from now on. */
        async hold(databaseId) {
          await hold([databaseId]);
          return held.get(databaseId);
        },

        /**
         * A file as it is by now, kept from others from now on.
         *
         * Someone can have moved or renamed it since it was looked up. What happens to it
         * then belongs to the database it is in now. That used to be in no step, and
         * going back left the row with the newer name.
         */
        async file(id) {
          const file = await tx.queryOne(
            `SELECT * FROM hq_files WHERE id = ?${tx.rowLock ?? ""}`,
            [id],
          );
          if (!file) throw notFound();
          await hold([file.parent_id]);
          return file;
        },

        /** What was there in a row, or in the columns and views of a database. */
        replaced(databaseId, fileId, was) {
          if (!held.has(databaseId) || Object.keys(was).length === 0) return;
          const files = replaced.get(databaseId) ?? new Map();
          files.set(fileId, earlier(files.get(fileId), was));
          replaced.set(databaseId, files);
        },

        /**
         * The same for a page that may be a row.
         *
         * @param file the row of hq_files as it was
         * @param set the columns of it that change
         * @param cells those that change, as `{ column, from }`
         */
        changed(file, set, cells = []) {
          if (file.kind !== "page") return;
          const isNew = (column) =>
            column in set && set[column] !== file[column];
          const moves = isNew("parent_id");
          const was = {
            ...(isNew("title") && { title: file.title }),
            ...(isNew("icon") && { icon: file.icon }),
            ...(isNew("position") && { position: file.position }),
            ...(isNew("trashed_at") && { trashed: Boolean(file.trashed_at) }),
            ...(moves && { in: file.parent_id }),
            ...(cells.length > 0 && {
              values: Object.fromEntries(cells.map((c) => [c.column, c.from])),
            }),
          };
          step.replaced(moves ? set.parent_id : file.parent_id, file.id, was);
          if (moves) step.replaced(file.parent_id, file.id, allOf(file));
        },

        /** For the history of a file, and of the database it is in. */
        happened(fileId, kind, detail, databaseId = null) {
          const isIn = held.has(databaseId) ? databaseId : null;
          events.push({ fileId, kind, detail, databaseId: isIn });
        },

        /** Stores all of it. Last in the transaction. */
        async end() {
          const named = new Set(events.map((e) => e.databaseId));
          const numbers = new Map();
          for (const id of held.keys()) {
            const files = replaced.get(id);
            if (!files && !named.has(id)) continue;
            if (number !== null && files)
              await past.write(tx, id, number, files);
            numbers.set(
              id,
              number ??
                (await past.add(tx, id, files ?? [], {
                  quiet: !named.has(id),
                })),
            );
          }
          await logEvents(
            tx,
            userId,
            at,
            events.map((e) => ({ ...e, step: numbers.get(e.databaseId) })),
          );
        },
      };
      return step;
    },

    /** Begins a step that takes several transactions, such as an import of a thousand
        rows, so that one entry of it goes back to before all of them. */
    async open(tx, databaseId) {
      return past.add(tx, databaseId, []);
    },

    /**
     * A file is about to be deleted forever, with everything in it. What it said is
     * forgotten. Only when a row was there is kept, so that going back can say that one
     * is missing.
     *
     * @param ids of the file and what goes with it
     * @param people the ids of those who could see it, when not everyone who can see the
     *   database could. Nobody else is told
     */
    async lose(tx, userId, file, ids, people) {
      const step = await steps.begin(tx, userId, [file.parent_id]);
      const database =
        file.kind === "page" && (await step.hold(file.parent_id));
      if (database) {
        const there = whenThere(
          await past.ofRow(tx, database.id, file.id),
          { in: database.id, trashed: Boolean(file.trashed_at) },
          await past.last(tx, database.id),
        );
        if (there.length > 0)
          step.replaced(database.id, database.id, {
            lost: [{ there, ...(people && { people }) }],
          });
      }
      await past.forget(tx, ids);
      await step.end();
    },
  };
  return steps;
}
