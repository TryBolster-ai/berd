import { earlier } from "./moment.mjs";

/* Keeps what databases were like before each change, so that all of one can go back to an
   earlier moment, see goBack.mjs. Every function works within a transaction that holds
   the database, and none asks who is asking.

   Everything someone does to a database is a step with a number, and each keeps only
   what it replaced. The entries of the history were not enough for that. They have no
   order within the same moment, and leave out what is not news to anyone: views,
   options, settings, icons, the order of rows, and what a cell said before its column got
   another type. What happened before HQ kept steps can only be put back one by one.

   The database itself is in each of its steps, so that no number is given twice after
   rows are deleted forever. There it also says whether the step is `quiet`, with nothing
   in the history, and how many `times` something was added to it. */

/** How many steps of a database are kept. More than its history shows, see MOST_OF_ROWS
    in history.mjs. */
const KEPT = 2_000;
/** Looked at every so often, as counting them reads all of them. */
const TIDY_EVERY = 100;
const AT_ONCE = 200;

const marks = (list) => list.map(() => "?").join(",");
const inPieces = (list) =>
  Array.from({ length: Math.ceil(list.length / AT_ONCE) }, (_, i) =>
    list.slice(i * AT_ONCE, (i + 1) * AT_ONCE),
  );

const headOf = async (tx, databaseId, step = null) => {
  const head = await tx.queryOne(
    `SELECT step, was_json FROM hq_database_past WHERE database_id = ? AND file_id = ? ${step === null ? "" : "AND step = ?"} ORDER BY step DESC LIMIT 1`,
    [databaseId, databaseId, ...(step === null ? [] : [step])],
  );
  return head && { step: head.step, was: JSON.parse(head.was_json) };
};
const newest = async (tx, databaseId) =>
  (await headOf(tx, databaseId)) ?? { step: 0, was: {} };

/** Views and widths of columns change all the time. What nobody reads about joins the
    quiet step before it, as there is no entry between the two to go back to. */
const joinedWith = async (tx, databaseId, last, files) => {
  const out = new Map(files);
  for (const ids of inPieces([...files.keys()]))
    for (const { file_id, was_json } of await tx.queryAll(
      `SELECT file_id, was_json FROM hq_database_past WHERE database_id = ? AND step = ? AND file_id IN (${marks(ids)})`,
      [databaseId, last.step, ...ids],
    ))
      out.set(file_id, earlier(JSON.parse(was_json), files.get(file_id)));
  const times = (last.was.times ?? 1) + 1;
  return out.set(databaseId, { ...out.get(databaseId), times });
};

const tidy = async (tx, databaseId) => {
  const last = await tx.queryOne(
    `SELECT step FROM hq_database_past WHERE database_id = ? AND file_id = ? ORDER BY step DESC LIMIT 1 OFFSET ${KEPT}`,
    [databaseId, databaseId],
  );
  if (last)
    await tx.exec(
      "DELETE FROM hq_database_past WHERE database_id = ? AND step <= ?",
      [databaseId, last.step],
    );
};

export const past = {
  /**
   * Puts something in a step that has its number.
   *
   * @param files what was there before, by the id of the file, see moment.mjs
   */
  async write(tx, databaseId, step, files) {
    for (const some of inPieces([...files]))
      await tx.exec(
        `INSERT INTO hq_database_past (database_id, step, file_id, was_json) VALUES ${some.map(() => "(?, ?, ?, ?)").join(", ")}
         ON CONFLICT(database_id, step, file_id) DO UPDATE SET was_json = excluded.was_json`,
        some.flatMap(([id, was]) => [
          databaseId,
          step,
          id,
          JSON.stringify(was),
        ]),
      );
  },

  /** Adds a step after the others, and gives its number. */
  async add(tx, databaseId, files, { quiet = false } = {}) {
    const last = await newest(tx, databaseId);
    const all = new Map([[databaseId, {}], ...files]);
    if (quiet && last.was.quiet) {
      const joined = await joinedWith(tx, databaseId, last, all);
      await past.write(tx, databaseId, last.step, joined);
      return last.step;
    }
    if (quiet) all.set(databaseId, { ...all.get(databaseId), quiet });
    const step = last.step + 1;
    await past.write(tx, databaseId, step, all);
    if (step % TIDY_EVERY === 0) await tidy(tx, databaseId);
    return step;
  },

  /** Another text after every change. With `step`, the last one there was while that
      step was the newest, or null when it is not kept. */
  async state(tx, databaseId, step = null) {
    const head =
      step === null
        ? await newest(tx, databaseId)
        : await headOf(tx, databaseId, step);
    return head && `${head.step}.${head.was.times ?? 1}`;
  },

  /** The number of the newest step, or 0 without any. */
  last: async (tx, databaseId) => (await newest(tx, databaseId)).step,

  /** The oldest step that is kept, or null without any. */
  async oldest(tx, databaseId) {
    const row = await tx.queryOne(
      "SELECT MIN(step) AS step FROM hq_database_past WHERE database_id = ?",
      [databaseId],
    );
    return row?.step ?? null;
  },

  /** What all steps from this one on have replaced, by file, as one. */
  async since(tx, databaseId, step) {
    const all = new Map();
    for (const { file_id, was_json } of await tx.queryAll(
      "SELECT file_id, was_json FROM hq_database_past WHERE database_id = ? AND step >= ? ORDER BY step ASC",
      [databaseId, step],
    ))
      all.set(file_id, earlier(all.get(file_id), JSON.parse(was_json)));
    return all;
  },

  /** The steps that one row is in, the oldest first. */
  async ofRow(tx, databaseId, rowId) {
    const rows = await tx.queryAll(
      "SELECT step, was_json FROM hq_database_past WHERE database_id = ? AND file_id = ? ORDER BY step ASC",
      [databaseId, rowId],
    );
    return rows.map((r) => ({ step: r.step, was: JSON.parse(r.was_json) }));
  },

  /** For databases and rows that are deleted forever. */
  async forget(tx, ids) {
    for (const column of ["file_id", "database_id"])
      await tx.exec(
        `DELETE FROM hq_database_past WHERE ${column} IN (${marks(ids)})`,
        ids,
      );
  },
};
