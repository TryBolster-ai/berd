import crypto from "node:crypto";

const MAX_KEPT = 80;

/** What someone and the agent said about one file. Everyone has their own. */
export function createChatStore({ db, now }) {
  return {
    async load(fileId, userId) {
      const row = await db.queryOne(
        "SELECT * FROM hq_file_chats WHERE file_id = ? AND user_id = ?",
        [fileId, userId],
      );
      return {
        messages: row ? JSON.parse(row.messages_json) : [],
        working: Boolean(row?.working),
      };
    },
    save: (fileId, userId, messages, working) =>
      db.exec(
        `INSERT INTO hq_file_chats (file_id, user_id, messages_json, working, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(file_id, user_id) DO UPDATE SET messages_json = excluded.messages_json, working = excluded.working, updated_at = excluded.updated_at`,
        [
          fileId,
          userId,
          JSON.stringify(messages.slice(-MAX_KEPT)),
          working ? 1 : 0,
          now(),
        ],
      ),
    clear: (fileId, userId) =>
      db.exec("DELETE FROM hq_file_chats WHERE file_id = ? AND user_id = ?", [
        fileId,
        userId,
      ]),
    /** Everything one person said to agents, beside any file. */
    clearAll: (userId) =>
      db.exec("DELETE FROM hq_file_chats WHERE user_id = ?", [userId]),
    /** Chats where an answer was on its way when HQ stopped. */
    async cutOff() {
      const rows = await db.queryAll(
        "SELECT * FROM hq_file_chats WHERE working = 1",
      );
      return rows.map((r) => ({
        fileId: r.file_id,
        userId: r.user_id,
        messages: JSON.parse(r.messages_json),
      }));
    },
    message: (role, text, more = {}) => ({
      id: `msg-${crypto.randomUUID()}`,
      role,
      text,
      at: now(),
      ...more,
    }),
  };
}

/** Whether HQ can take back what a message did. A suggestion is taken back by rejecting
    it in the page, and steps by the editor that carried them out. */
export const canUndo = (m) =>
  Boolean(m.change || m.renamed) && !m.suggestion && !m.operations;

/** A message as the browser gets it. What undoing it needs stays here. */
export const shown = ({ change, renamed, ...m }) => ({
  ...m,
  canUndo: canUndo({ ...m, change, renamed }),
});

/** The conversation before the last request, when that came to nothing. */
export function withoutLastTry(messages) {
  const last = messages.at(-1);
  if (!last?.failed && !last?.stopped) return messages;
  return messages.slice(0, messages.at(-2)?.role === "user" ? -2 : -1);
}

/** What was said before, for the model, with what became of its changes. Without
    that it would build on text that is not there any more. */
export const talkOf = (messages) =>
  messages
    .filter((m) => !m.failed && !m.stopped)
    .map((m) => {
      if (m.role === "user") return `Person: ${m.text}`;
      const after = m.undone
        ? "\n(They took this change back.)"
        : m.suggestion
          ? "\n(These changes were suggestions. They may have accepted or rejected them since.)"
          : m.result
            ? `\n(What came of it: ${m.result})`
            : "";
      return `You: ${m.text}${after}`;
    })
    .join("\n\n");
