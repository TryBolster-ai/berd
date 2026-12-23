import crypto from "node:crypto";

/* The lists behind files that several people have open, see live.mjs: one for each file,
   in the database, with what is needed of it in memory. */

export const isSaved = (s) => s.saved >= s.changed;

export function createLiveLists({ db, blobs, presence, clock }) {
  /** Those in use, by file. The database has them all. */
  const sessions = new Map();
  const queues = new Map();

  /** One thing at a time for each file. */
  const inOrder = (fileId, work) => {
    const next = (queues.get(fileId) ?? Promise.resolve()).then(work, work);
    const done = next.catch(() => {});
    queues.set(fileId, done);
    void done.then(() => {
      if (queues.get(fileId) === done) queues.delete(fileId);
    });
    return next;
  };

  const tell = (s, data) =>
    presence.tell(s.fileId, "file_live", { session: s.id, ...data });

  /** Takes an entry into account, from the list or just made. */
  const take = (s, e) => {
    s.seq = e.seq;
    if (e.kind === "join") {
      s.members.set(e.clientId, {
        userId: e.userId,
        canEdit: e.body.canEdit,
      });
      s.numbers.set(e.clientId, e.body.index);
    } else if (e.kind === "leave") {
      s.members.delete(e.clientId);
      if (s.writer?.clientId === e.clientId) s.writer = null;
    } else if (e.kind === "changes") {
      s.changed = e.seq;
      s.changedBy.set(e.clientId, e.seq);
      s.wrote.push({ seq: e.seq, userId: e.userId });
    }
    if (e.n) s.heard.set(e.clientId, e.n);
  };

  const entryOf = (r) => ({
    seq: r.seq,
    kind: r.kind,
    clientId: r.client_id,
    userId: r.user_id,
    n: r.client_n,
    at: Date.parse(r.created_at),
    body: JSON.parse(r.body_json),
  });
  const entries = async (fileId, after) =>
    (
      await db.queryAll(
        "SELECT * FROM hq_live_log WHERE file_id = ? AND seq > ? ORDER BY seq",
        [fileId, after],
      )
    ).map(entryOf);

  const load = async (fileId) => {
    if (sessions.has(fileId)) return sessions.get(fileId);
    const row = await db.queryOne(
      "SELECT * FROM hq_live_sessions WHERE file_id = ?",
      [fileId],
    );
    if (!row) return null;
    const s = {
      fileId,
      id: row.id,
      base: row.base_blob,
      saved: row.saved_seq,
      seq: 0,
      /** The newest entry that changed the file. */
      changed: 0,
      /** The same for each tab. */
      changedBy: new Map(),
      wrote: [],
      members: new Map(),
      /** What the editors call each tab. One whose connection was lost keeps its
          number. */
      numbers: new Map(),
      /** The last thing each tab sent, so that sending it twice counts once. */
      heard: new Map(),
      writer: null,
      opening: null,
      saving: null,
      waitingSince: null,
      rest: 0,
      timer: null,
      waiting: new Set(),
    };
    for (const e of await entries(fileId, 0)) take(s, e);
    sessions.set(fileId, s);
    return s;
  };

  const add = async (s, { kind, clientId, userId, n = null, body = null }) => {
    const e = { seq: s.seq + 1, kind, clientId, userId, n, at: clock(), body };
    try {
      await db.exec(
        "INSERT INTO hq_live_log (file_id, seq, kind, client_id, user_id, client_n, body_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          s.fileId,
          e.seq,
          kind,
          clientId,
          userId,
          n,
          JSON.stringify(body),
          new Date(e.at).toISOString(),
        ],
      );
    } catch (err) {
      // Maybe it is in there all the same, or during a release the other server has
      // added something. What is in memory is looked up again, so that asking once more
      // helps.
      clearTimeout(s.timer);
      sessions.delete(s.fileId);
      throw err;
    }
    take(s, e);
    tell(s, { entry: e });
    return e;
  };

  const start = async (file) => {
    await db.exec(
      "INSERT INTO hq_live_sessions (file_id, id, saved_seq, created_at) VALUES (?, ?, 0, ?)",
      [file.id, `live-${crypto.randomUUID()}`, new Date(clock()).toISOString()],
    );
    return load(file.id);
  };

  /** Throws the list away. The file itself has everything. */
  const drop = async (s) => {
    clearTimeout(s.timer);
    sessions.delete(s.fileId);
    for (const look of s.waiting) look();
    const media = await db.queryAll(
      "SELECT blob_id FROM hq_live_media WHERE file_id = ?",
      [s.fileId],
    );
    await db.transaction(async (tx) => {
      for (const table of ["hq_live_sessions", "hq_live_log", "hq_live_media"])
        await tx.exec(`DELETE FROM ${table} WHERE file_id = ?`, [s.fileId]);
    });
    for (const id of [s.base, ...media.map((m) => m.blob_id)].filter(Boolean))
      await blobs
        .deleteBlob(id)
        .catch((err) => console.error("[files]", err.message));
  };

  return {
    inOrder,
    load,
    start,
    add,
    entries,
    tell,
    drop,
    /** Whether it is still in use. */
    has: (s) => sessions.get(s.fileId) === s,
    all: () => [...sessions.values()],
    /** The files with a list that got nothing new since then. */
    async quietSince(time) {
      const rows = await db.queryAll(
        `SELECT s.file_id FROM hq_live_sessions s WHERE s.created_at < ? AND COALESCE(
           (SELECT l.created_at FROM hq_live_log l WHERE l.file_id = s.file_id
            ORDER BY l.seq DESC LIMIT 1), '') < ?`,
        Array(2).fill(new Date(time).toISOString()),
      );
      return rows.map((r) => r.file_id);
    },
    /** What is under way. */
    idle: () => Promise.all(queues.values()),
  };
}
