import { isRow, rowOf } from "./database/load.mjs";
import { past } from "./database/past.mjs";

/** How far back the list of a database goes. The page of a row has all of its own. */
const MOST_OF_ROWS = 500;
const NEWEST_FIRST = "ORDER BY created_at DESC, id DESC";

/** Everything that happened to a file, newest first: who changed what is in it, and
    who renamed, moved or shared it. For people who may edit, because an earlier
    version can hold what was taken out before the file was shown to others. */
export function createHistory({ db, lookup, versions, databases }) {
  const shown = (event, row) => ({
    id: event.id,
    kind: event.kind,
    userId: event.user_id,
    fileId: event.file_id,
    // The browser does not know a row that is in the trash.
    ...(row && { title: row.title }),
    detail: JSON.parse(event.detail_json),
    createdAt: event.created_at,
  });

  /** The rows that some entries are about, by id, as far as this person may see them. */
  const seenRows = async (userId, events, parents) => {
    const files = await databases.loader.byIds(
      new Set(events.map((e) => e.file_id)),
    );
    const seen = await databases.loader.allowed(
      userId,
      files,
      parents,
      "viewer",
    );
    return new Map(seen.filter((f) => isRow(rowOf(f))).map((f) => [f.id, f]));
  };

  /** How many rows went back in each step that put everything back. Nobody hears of
      those that are not for them, so two people can read two numbers. */
  const rowsPutBack = async (userId, databaseId, parents) => {
    const events = await db.queryAll(
      "SELECT file_id, step FROM hq_file_events WHERE database_id = ? AND file_id <> ? AND kind = 'putBack'",
      [databaseId, databaseId],
    );
    const rows = await seenRows(userId, events, parents);
    return Map.groupBy(
      events.filter((e) => rows.has(e.file_id)),
      (e) => e.step,
    );
  };

  /**
   * What happened to a database and its rows. It has nothing written in itself, and used
   * to say that there was nothing in its history, whatever people changed.
   *
   * Entries that everything can go back to before say so, see database/goBack.mjs. Those
   * from before HQ kept what that takes cannot, nor what happened to a row while it was
   * in another database.
   */
  const ofDatabase = async (userId, file, own) => {
    const { parents } = await lookup.open(userId, file.id, "viewer", {
      inTrash: true,
    });
    const events = await db.queryAll(
      // Where everything went back, the database has one entry for all rows.
      `SELECT * FROM hq_file_events WHERE file_id IN (SELECT id FROM hq_files WHERE parent_id = ? AND kind = 'page') AND kind <> 'putBack' ${NEWEST_FIRST} LIMIT ${MOST_OF_ROWS}`,
      [file.id],
    );
    const rows = await seenRows(userId, events, parents);
    const putBack = own.some((e) => e.kind === "putBack")
      ? await rowsPutBack(userId, file.id, parents)
      : new Map();
    const oldest = await past.oldest(db, file.id);
    const canGoBack = (e) =>
      e.database_id === file.id && oldest !== null && e.step >= oldest;
    return [...events.filter((e) => rows.has(e.file_id)), ...own]
      .sort(
        (a, b) =>
          b.created_at.localeCompare(a.created_at) ||
          (b.step ?? 0) - (a.step ?? 0),
      )
      .slice(0, MOST_OF_ROWS)
      .map((e) => {
        const entry = shown(e, rows.get(e.file_id));
        if (e.kind === "putBack")
          entry.detail.rows = putBack.get(e.step)?.length ?? 0;
        return { ...entry, canGoBack: canGoBack(e) };
      });
  };

  return {
    async list(userId, fileId) {
      const { file } = await lookup.open(userId, fileId, "editor", {
        inTrash: true,
      });
      const own = await db.queryAll(
        `SELECT * FROM hq_file_events WHERE file_id = ? ${NEWEST_FIRST}`,
        [file.id],
      );
      return {
        current: file.version_id,
        versions: await versions.list(file.id),
        events:
          file.kind === "database"
            ? await ofDatabase(userId, file, own)
            : own.map((e) => shown(e)),
      };
    },
    async name(userId, fileId, versionId, name) {
      const { file } = await lookup.open(userId, fileId, "editor");
      await versions.name(file, versionId, name);
    },
  };
}
