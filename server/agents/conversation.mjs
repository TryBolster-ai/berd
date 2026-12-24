import { shortTime } from "./clock.mjs";
import { isMadeUp } from "./madeUp.mjs";

/** How far back an agent reads. */
const MESSAGES = 40;
const LETTERS = 24_000;
/** Of one message that is not the question. */
const LONGEST = 4_000;
/** Of the channel around a thread, to know what the thread is about. */
const AROUND = 8;

/**
 * What was said where an agent answers. It used to get only the one message it was
 * asked with, so it could not follow a conversation or know what "that" was.
 *
 * Everyone who can read the answer can read all of this, as it stands in the same place.
 */
export function createConversations({ db }) {
  /* After that place only what agents answered: someone can write their next question
     while the first is being answered. What people wrote after it is not theirs to
     answer yet. Without a place it is the end of the conversation: a number above every
     place does not fit the column in Postgres, so every such question failed there. */
  const rowsUpTo = async (threadKey, order, limit) =>
    (
      await db.queryAll(
        `SELECT * FROM messages
         WHERE thread_key = ?
         ${order === null ? "" : "AND (sort_order <= ? OR is_agent = 1)"}
         ORDER BY sort_order DESC, created_at DESC LIMIT ${limit}`,
        order === null ? [threadKey] : [threadKey, order],
      )
    ).reverse();

  const said = (row) => ({
    author: row.author,
    isAgent: Boolean(row.is_agent),
    text: row.body,
    at: row.created_at,
  });
  const repliesOf = (row) =>
    JSON.parse(row.replies_json || "[]")
      // Some old ones hold something else than text.
      .filter((r) => typeof r?.text === "string")
      .map((r) => ({
        id: r.id,
        author: String(r.author ?? ""),
        isAgent: Boolean(r.isAgent),
        text: r.text,
        // A reply does not hold the day.
        time: r.time,
        inThread: true,
      }));

  return {
    /**
     * A question and what it follows, or null when it was deleted.
     *
     * @param replyId the question is this reply in the thread of `messageId`
     * @param inThread the answer goes in that thread
     */
    async around({ threadKey, messageId, replyId, inThread }) {
      const root = await db.getMessage(messageId);
      if (root?.thread_key !== threadKey) return null;
      const earlier = (
        await rowsUpTo(threadKey, root.sort_order, inThread ? AROUND : MESSAGES)
      ).filter((r) => r.id !== root.id);
      const before = earlier.flatMap((r) =>
        inThread ? [said(r)] : [said(r), ...repliesOf(r)],
      );
      const replies = inThread ? repliesOf(root) : [];
      if (!replyId)
        return { question: said(root), before: [...before, ...replies] };
      const at = replies.findIndex((r) => r.id === replyId);
      if (at < 0) return null;
      const known = replies.filter((r, i) => i < at || (i > at && r.isAgent));
      return {
        question: replies[at],
        before: [...before, said(root), ...known],
      };
    },

    /** The end of a conversation, for a question that comes without its place in it. An
        app from before `around` sends only the words, which may be there already. */
    async latest(threadKey, question) {
      const rows = await rowsUpTo(threadKey, null, MESSAGES);
      if (rows.at(-1)?.body === question) rows.pop();
      return rows.flatMap((r) => [said(r), ...repliesOf(r)]);
    },
  };
}

/** What was said, for a model to read: the last of it that fits.
    @param me the handle of the agent that reads it */
export function transcript(entries, { me, zone }) {
  const lines = [];
  let letters = 0;
  for (const e of entries.toReversed()) {
    if (e.isAgent && isMadeUp(e.text)) continue;
    const who = e.isAgent && e.author === me ? `${e.author} (you)` : e.author;
    const when = e.at ? shortTime(e.at, zone) : e.time;
    const text =
      e.text.length > LONGEST ? `${e.text.slice(0, LONGEST)} [cut]` : e.text;
    const line = `${e.inThread ? "  (in the thread) " : ""}${who}${when ? ` [${when}]` : ""}: ${text}`;
    letters += line.length;
    if (letters > LETTERS) break;
    lines.unshift(line);
  }
  return lines.join("\n");
}
