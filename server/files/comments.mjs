import crypto from "node:crypto";
import { atLeast } from "./access.mjs";
import { FileError } from "./errors.mjs";
import { onceId } from "./onceId.mjs";

const MAX_BODY = 10_000;
const MAX_ANCHOR = 5_000;
/** How much of a comment the inbox shows. */
const MAX_SHOWN = 200;

/* The same as in the client, chat/mentionPattern.ts. */
const MENTION = /(^|[^\w@#/&.-])(@[a-z0-9](?:[\w-]*[a-z0-9])?)/gi;
const handlesIn = (text) =>
  new Set([...text.matchAll(MENTION)].map((m) => m[2].toLowerCase()));

/** Comments on a file, in threads that can be resolved. */
export function createComments({ db, lookup, tellOpen, notices, now }) {
  const body = (text) => {
    const clean = String(text ?? "").trim();
    if (!clean) throw new FileError("Write something first");
    // The box gives the words back. The end of them used to be cut off without a word.
    if (clean.length > MAX_BODY)
      throw new FileError(
        `A comment can have ${MAX_BODY.toLocaleString("en")} letters, and that is more`,
      );
    return clean;
  };
  const find = async (file, id, { on = db, lock = "" } = {}) => {
    const row = await on.queryOne(
      `SELECT * FROM hq_file_comments WHERE id = ? AND file_id = ?${lock}`,
      [String(id ?? ""), file.id],
    );
    if (!row) throw new FileError("That comment no longer exists", 404);
    return row;
  };
  /** The first comment of a thread, which nobody can delete or answer until `tx` ends.
      An answer that came while its thread was being deleted used to be stored where
      nobody ever saw it. Now it is refused, and its words are in the box again. */
  const holdThread = (tx, file, id) =>
    find(file, id, { on: tx, lock: tx.rowLock ?? "" });
  const tell = (file) => tellOpen(file.id, "file_comments", {});

  const peopleWith = async (handles) =>
    handles.length === 0
      ? []
      : (
          await db.queryAll(
            `SELECT id FROM users WHERE LOWER(handle) IN (${handles.map(() => "?").join(",")})`,
            handles,
          )
        ).map((p) => p.id);

  /** The people a new text names and the old one did not. */
  const newlyNamed = (before, after) => {
    const old = handlesIn(before);
    return peopleWith([...handlesIn(after)].filter((h) => !old.has(h)));
  };

  /** Whoever wrote in a thread or was named in it follows it, and hears of every
      answer. The panel shows the same threads under "Mine". */
  const followersOf = async (thread) => {
    const said = await db.queryAll(
      "SELECT author_id, body FROM hq_file_comments WHERE thread_id = ?",
      [thread],
    );
    const named = handlesIn(said.map((c) => c.body).join("\n"));
    return [...said.map((c) => c.author_id), ...(await peopleWith([...named]))];
  };

  return {
    async list(userId, fileId) {
      const { file } = await lookup.open(userId, fileId);
      const rows = await db.queryAll(
        "SELECT * FROM hq_file_comments WHERE file_id = ? ORDER BY created_at ASC, CASE WHEN id = thread_id THEN 0 ELSE 1 END ASC, id ASC",
        [file.id],
      );
      return rows.map((r) => ({
        id: r.id,
        threadId: r.thread_id,
        authorId: r.author_id,
        body: r.body,
        anchor: r.anchor_json ? JSON.parse(r.anchor_json) : null,
        createdAt: r.created_at,
        editedAt: r.edited_at,
        resolvedBy: r.resolved_by,
        resolvedAt: r.resolved_at,
      }));
    },

    /**
     * Who is named is read from the text, the same as when it is changed later.
     *
     * @param key see onceId.mjs. The same comment sent again after its answer was lost
     *   used to be there twice, and to tell everyone twice
     */
    async add(userId, fileId, { threadId, text, anchor, key }) {
      const { file, access } = await lookup.open(userId, fileId, "commenter");
      const said = body(text);
      const id =
        onceId("com", key && `${userId}:${key}`, file.id) ??
        `com-${crypto.randomUUID()}`;
      const thread = threadId ? (await find(file, threadId)).thread_id : id;
      const where = anchor && !threadId ? JSON.stringify(anchor) : null;
      if (where && where.length > MAX_ANCHOR)
        throw new FileError("Select less text to comment on");
      await db.transaction(async (tx) => {
        if (threadId) await holdThread(tx, file, thread);
        const [isNew] = await tx.queryAll(
          "INSERT INTO hq_file_comments (id, file_id, thread_id, author_id, body, anchor_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
          [id, file.id, thread, userId, said, where, now()],
        );
        // An answer to something settled opens it again.
        if (threadId && isNew)
          await tx.exec(
            "UPDATE hq_file_comments SET resolved_by = NULL, resolved_at = NULL WHERE id = ?",
            [thread],
          );
      });
      tell(file);
      // Also when it was there already: the server may have stopped before this.
      const canSee = access.canSee(file.id);
      const named = (await newlyNamed("", said)).filter(canSee);
      const following = [file.owner_id, ...(await followersOf(thread))].filter(
        (p) => canSee(p) && !named.includes(p),
      );
      const detail = {
        text: said.slice(0, MAX_SHOWN),
        threadId: thread,
        commentId: id,
      };
      await notices.send(userId, file.id, named, "mention", detail);
      await notices.send(userId, file.id, following, "comment", detail);
      return { id };
    },

    /** Changes the words of one's own comment, or settles a thread. Someone named
        only now hears of it like anyone named at first. */
    async update(userId, fileId, id, { text, resolved }) {
      const { file, access } = await lookup.open(userId, fileId, "commenter");
      const comment = await find(file, id);
      if (text !== undefined) {
        if (comment.author_id !== userId)
          throw new FileError("Only its author can change a comment", 403);
        const said = body(text);
        await db.exec(
          "UPDATE hq_file_comments SET body = ?, edited_at = ? WHERE id = ?",
          [said, now(), comment.id],
        );
        const named = await newlyNamed(comment.body, said);
        await notices.send(
          userId,
          file.id,
          named.filter(access.canSee(file.id)),
          "mention",
          {
            text: said.slice(0, MAX_SHOWN),
            threadId: comment.thread_id,
            commentId: comment.id,
          },
        );
      }
      if (resolved !== undefined)
        await db.exec(
          "UPDATE hq_file_comments SET resolved_by = ?, resolved_at = ? WHERE id = ?",
          [
            resolved ? userId : null,
            resolved ? now() : null,
            comment.thread_id,
          ],
        );
      tell(file);
    },

    /** Deleting the first comment deletes the answers to it. */
    async remove(userId, fileId, id) {
      const { file, role } = await lookup.open(userId, fileId, "commenter");
      const comment = await find(file, id);
      if (comment.author_id !== userId && !atLeast(role, "owner"))
        throw new FileError("Only its author can delete a comment", 403);
      const gone = await db.transaction(async (tx) => {
        await holdThread(tx, file, comment.id);
        const all = await tx.queryAll(
          "SELECT id FROM hq_file_comments WHERE id = ? OR (thread_id = ? AND file_id = ?)",
          [comment.id, comment.id, file.id],
        );
        await tx.exec(
          "DELETE FROM hq_file_comments WHERE id = ? OR (thread_id = ? AND file_id = ?)",
          [comment.id, comment.id, file.id],
        );
        return all;
      });
      await notices.takeBack(
        file.id,
        gone.map((g) => g.id),
      );
      tell(file);
    },
  };
}
