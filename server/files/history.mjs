/** Everything that happened to a file, newest first: who changed what is in it, and
    who renamed, moved or shared it. For people who may edit, because an earlier
    version can hold what was taken out before the file was shown to others. */
export function createHistory({ db, lookup, versions }) {
  return {
    async list(userId, fileId) {
      const { file } = await lookup.open(userId, fileId, "editor", {
        inTrash: true,
      });
      const events = await db.queryAll(
        "SELECT * FROM hq_file_events WHERE file_id = ? ORDER BY created_at DESC, id DESC",
        [file.id],
      );
      return {
        current: file.version_id,
        versions: await versions.list(file.id),
        events: events.map((e) => ({
          id: e.id,
          kind: e.kind,
          userId: e.user_id,
          detail: JSON.parse(e.detail_json),
          createdAt: e.created_at,
        })),
      };
    },
    async name(userId, fileId, versionId, name) {
      const { file } = await lookup.open(userId, fileId, "editor");
      await versions.name(file, versionId, name);
    },
  };
}
