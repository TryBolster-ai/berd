import { isRow, rowOf } from "./database/load.mjs";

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

  /**
   * What happened to the rows of a database, which has nothing written in itself. It
   * used to say that there was nothing in its history, whatever people changed.
   */
  const ofRows = async (userId, databaseId) => {
    const { parents } = await lookup.open(userId, databaseId, "viewer", {
      inTrash: true,
    });
    const events = await db.queryAll(
      `SELECT * FROM hq_file_events WHERE file_id IN (SELECT id FROM hq_files WHERE parent_id = ? AND kind = 'page') ${NEWEST_FIRST} LIMIT ${MOST_OF_ROWS}`,
      [databaseId],
    );
    const files = await databases.loader.byIds(
      new Set(events.map((e) => e.file_id)),
    );
    const seen = await databases.loader.allowed(
      userId,
      files,
      parents,
      "viewer",
    );
    const rows = new Map(
      seen.filter((f) => isRow(rowOf(f))).map((f) => [f.id, f]),
    );
    return events
      .filter((e) => rows.has(e.file_id))
      .map((e) => shown(e, rows.get(e.file_id)));
  };

  return {
    async list(userId, fileId) {
      const { file } = await lookup.open(userId, fileId, "editor", {
        inTrash: true,
      });
      const own = (
        await db.queryAll(
          `SELECT * FROM hq_file_events WHERE file_id = ? ${NEWEST_FIRST}`,
          [file.id],
        )
      ).map((e) => shown(e));
      const events =
        file.kind === "database"
          ? [...(await ofRows(userId, file.id)), ...own]
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .slice(0, MOST_OF_ROWS)
          : own;
      return {
        current: file.version_id,
        versions: await versions.list(file.id),
        events,
      };
    },
    async name(userId, fileId, versionId, name) {
      const { file } = await lookup.open(userId, fileId, "editor");
      await versions.name(file, versionId, name);
    },
  };
}
