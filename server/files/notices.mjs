import crypto from "node:crypto";
import { onceId } from "./onceId.mjs";

const MAX_SHOWN = 100;

/**
 * Tells people about files, in their Files inbox. Only ever about a file they can
 * open, except for a request, which goes to whoever decides about the file.
 *
 * A request stays unread until it is answered, however often the inbox is opened,
 * because someone is waiting for it. Every other notice is read once it was seen.
 */
export function createNotices({ db, broadcast, now, lookup }) {
  const tell = (userId, fileId, kind) =>
    broadcast("file_notice", { fileId, kind }, (id) => id === userId);

  /** Letting someone in answers what they asked, also from the share dialog. */
  const settle = async (fileId, askedBy) => {
    const open = await db.queryAll(
      "SELECT DISTINCT user_id FROM hq_file_notices WHERE file_id = ? AND from_id = ? AND kind = 'request' AND read_at IS NULL",
      [fileId, askedBy],
    );
    await db.exec(
      "UPDATE hq_file_notices SET read_at = ? WHERE file_id = ? AND from_id = ? AND kind = 'request' AND read_at IS NULL",
      [now(), fileId, askedBy],
    );
    for (const { user_id } of open) tell(user_id, fileId, "request");
  };

  return {
    /** Leaves out people who left. They are still the owners of files and the authors
        of comments, and nobody would ever read what they were sent.

        About one comment everyone hears once in each way, however often it is sent. */
    async send(fromId, fileId, userIds, kind, detail = {}) {
      const here = await lookup.people();
      const about = detail.commentId && `${kind}:${detail.commentId}`;
      for (const userId of new Set(userIds)) {
        if (userId === fromId || !here.has(userId)) continue;
        const [isNew] = await db.queryAll(
          "INSERT INTO hq_file_notices (id, user_id, file_id, kind, from_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
          [
            onceId("not", about, userId) ?? `not-${crypto.randomUUID()}`,
            userId,
            fileId,
            kind,
            fromId,
            JSON.stringify(detail),
            now(),
          ],
        );
        if (!isNew) continue;
        if (kind === "shared") await settle(fileId, userId);
        tell(userId, fileId, kind);
      }
    },

    /** Leaves out files this person can no longer open. The words in a notice are
        from the file, and it is not theirs to read any more. */
    async list(userId) {
      const rows = await db.queryAll(
        `SELECT n.* FROM hq_file_notices n JOIN hq_files f ON f.id = n.file_id
         WHERE n.user_id = ?
         ORDER BY CASE WHEN n.kind = 'request' AND n.read_at IS NULL THEN 0 ELSE 1 END, n.created_at DESC
         LIMIT ${MAX_SHOWN}`,
        [userId],
      );
      // Read first, so that a request never falls off the end while someone waits.
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      if (rows.length === 0) return [];
      const { access } = await lookup.all();
      const canOpen = (r) => access.canSee(r.file_id)(userId);
      /* Nothing left to answer: they got in another way, such as through the folder,
         or somebody else decides about the file by now. */
      const isOver = (r) =>
        r.kind === "request" &&
        (access.canSee(r.file_id)(r.from_id) ||
          access.roleOf(userId, r.file_id) !== "owner");
      return rows.filter(canOpen).map((r) => ({
        id: r.id,
        fileId: r.file_id,
        kind: r.kind,
        fromId: r.from_id,
        detail: JSON.parse(r.detail_json),
        createdAt: r.created_at,
        readAt: r.read_at ?? (isOver(r) ? r.created_at : null),
      }));
    },

    /** Everything up to now, as opening the inbox shows all of it. */
    read: (userId) =>
      db.exec(
        "UPDATE hq_file_notices SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND kind <> 'request'",
        [now(), userId],
      ),

    /** Turns down a request, or takes that back. Whoever asked is not told, as with
        any request that nobody answers, but they can ask again. */
    async answer(userId, id, answered) {
      await db.exec(
        "UPDATE hq_file_notices SET read_at = ? WHERE id = ? AND user_id = ? AND kind = 'request'",
        [answered ? now() : null, String(id ?? ""), userId],
      );
    },

    /** Someone was removed. Their inbox goes, and so does what they asked for and will
        not come to use. What they said in comments stays in the inboxes of others. */
    async forgetPerson(userId) {
      const asked = await db.queryAll(
        "SELECT user_id, file_id FROM hq_file_notices WHERE from_id = ? AND kind = 'request'",
        [userId],
      );
      await db.exec(
        "DELETE FROM hq_file_notices WHERE user_id = ? OR (from_id = ? AND kind = 'request')",
        [userId, userId],
      );
      for (const { user_id, file_id } of asked)
        tell(user_id, file_id, "request");
    },

    /** For a comment that was deleted: what it said goes from the inbox too. */
    async takeBack(fileId, commentIds) {
      const rows = await db.queryAll(
        "SELECT id, user_id, kind, detail_json FROM hq_file_notices WHERE file_id = ? AND kind IN ('comment', 'mention')",
        [fileId],
      );
      const gone = rows.filter((r) =>
        commentIds.includes(JSON.parse(r.detail_json).commentId),
      );
      for (const { id } of gone)
        await db.exec("DELETE FROM hq_file_notices WHERE id = ?", [id]);
      for (const userId of new Set(gone.map((r) => r.user_id)))
        tell(userId, fileId, "comment");
    },
  };
}
