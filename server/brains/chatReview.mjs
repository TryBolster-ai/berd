import crypto from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { findNotes } from "./reviewer.mjs";
import { whoReads } from "./whoReads.mjs";

/* Everything people work on should end up in the company brain, wherever they write
   it: in channels, to each other and to an agent. So a model reads a conversation once
   it is quiet, and saves what is useful to others. The people in it are told there,
   with the page, and can delete it.

   An agent used to save from a private conversation by itself, in the middle of it and
   without anyone looking at whether others may know. It no longer can. In an open
   channel it still does, because everyone can read that anyway.

   What it leaves alone:
   - What agents answered. In private that can be made from brains that few people may
     open, and nobody can tell from the words. People say what they take from it.
   - Files people send, of which it only sees the name.
   - What workflows, mods and HQ itself post.
   - Messages from before this existed. Nobody had said that they would be read. */

const EVERY_MS = 5 * 60_000;
/** A chat is read as a whole and not in the middle of a thought. */
const QUIET_MS = 15 * 60_000;
/** After this a message is read although the others go on. */
const LONGEST_MS = 4 * 3_600_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Of one chat at a time. The rest follows in the next round. */
const MAX_LETTERS = 60_000;
/** What a model gets again of what it has read, to understand what is new. */
const BEFORE = { messages: 20, letters: 10_000 };

/* `messages.brain_review` holds the moment when a message is to be read, and this once
   it was. Nothing is there for one from before all this. It comes after every moment
   in the alphabet, so it is never due. */
const READ = "read";

const iso = (ms) => new Date(ms).toISOString();
const listOf = (ids) => ids.map(() => "?").join(",");

/** What people wrote in a message and in the thread under it. */
const wordsIn = (row) =>
  [
    {
      author: row.author,
      text: row.body,
      isAgent: Boolean(row.is_agent),
      on: row.created_at.slice(0, 10),
    },
    // An answer holds no day, and can be from much later than the message.
    ...JSON.parse(row.replies_json || "[]").map((r) => ({ ...r, on: null })),
  ]
    .filter((w) => !w.isAgent)
    // Some old replies hold something else than text.
    .map(({ author, text, on }) => ({
      author: String(author ?? ""),
      text: String(text ?? "").slice(0, MAX_LETTERS),
      on,
    }));

/** The first of these that fit, and always one. A message costs something by itself. */
const thatFit = (items, lettersOf, max) => {
  let letters = 0;
  const end = items.findIndex((item, i) => {
    letters += lettersOf(item) + 20;
    return i > 0 && letters > max;
  });
  return end < 0 ? items : items.slice(0, end);
};
const lettersIn = (row) =>
  wordsIn(row).reduce((sum, w) => sum + w.text.length, 0);

/**
 * @param complete asks a model
 * @param connected whether there is one to ask. Until then chats wait
 * @param search finds documents in brains
 * @param pages makes and deletes the pages, see savedPages.mjs
 * @param post puts a message in a conversation, for those who can read it
 */
export function createChatReview({
  db,
  complete,
  connected,
  search,
  pages,
  post,
}) {
  let timer = null;
  let running = Promise.resolve();
  /** What was found is being saved, which is not to be left half done. */
  let saving = Promise.resolve();
  let stopped = false;

  /** Takes what is due, so that no other server reads it too. It is due again if this
      one does not get to the end: after an hour, and then after as long as the oldest
      of it has waited, up to a day. So words that no model accepts cost one question a
      day, and not one an hour for as long as others go on writing. What was read
      together with them waits with them. */
  const take = async (threadKey, now) => {
    const waiting = await db.queryAll(
      "SELECT * FROM messages WHERE thread_key = ? AND brain_review <= ? ORDER BY sort_order, created_at",
      [threadKey, iso(now)],
    );
    if (waiting.length === 0) return [];
    const some = thatFit(waiting, lettersIn, MAX_LETTERS);
    const oldest = Math.min(...some.map((r) => Date.parse(r.created_at)));
    const wait = Math.min(DAY_MS, Math.max(HOUR_MS, now - oldest));
    const rows = await db.queryAll(
      `UPDATE messages SET brain_review = ? WHERE id IN (${listOf(some)}) AND brain_review <= ? RETURNING *`,
      [iso(now + wait), ...some.map((r) => r.id), iso(now)],
    );
    return rows.sort((a, b) => a.sort_order - b.sort_order);
  };

  /** The last of what was read already. Without it, "so it closes in March" had lost
      that someone said an hour before to keep it between them. */
  const beforeThem = async (threadKey, [first]) => {
    const rows = await db.queryAll(
      `SELECT * FROM messages WHERE thread_key = ? AND brain_review = ? AND sort_order < ?
       ORDER BY sort_order DESC LIMIT ${BEFORE.messages}`,
      [threadKey, READ, first.sort_order],
    );
    return thatFit(
      rows.flatMap((row) => wordsIn(row).reverse()),
      (w) => w.text.length,
      BEFORE.letters,
    ).reverse();
  };

  /** Marks them as read, and tells whether they are still what the model read. If
      someone changed or deleted one while it thought, all of them are read again
      later. What they took back used to be saved all the same. */
  const settle = (threadKey, rows) =>
    db.transaction(async (tx) => {
      const ids = rows.map((r) => r.id);
      const now = new Map(
        (
          await tx.queryAll(
            `SELECT id, thread_key, body, replies_json FROM messages WHERE id IN (${listOf(ids)}) ORDER BY id${tx.rowLock}`,
            ids,
          )
        ).map((r) => [r.id, r]),
      );
      const isSame = rows.every((r) => {
        const it = now.get(r.id);
        return (
          it?.thread_key === threadKey &&
          it.body === r.body &&
          it.replies_json === r.replies_json
        );
      });
      if (isSame)
        await tx.exec(
          `UPDATE messages SET brain_review = ? WHERE id IN (${listOf(ids)})`,
          [READ, ...ids],
        );
      return isSame;
    });

  /** Saves a note and tells the people it came from. Never the one without the other:
      they would not know of a page about their words, and could not delete it. */
  const publish = async (threadKey, { open, brains }, note) => {
    const id = `msg-${Date.now().toString(36)}-${crypto.randomUUID()}`;
    const brain = brains.find((b) => b.id === note.brainId);
    const fileId = await pages.save({ messageId: id, ...note });
    try {
      await post(threadKey, {
        id,
        author: "Bolster HQ",
        badge: "Agent",
        isAgent: true,
        text: open
          ? "Saved to the company brain. If it is not right, change or delete the page."
          : "Saved to the company brain, without saying who wrote it. If others should not see it, delete the page.",
        card: {
          title: note.title,
          sub: brain.open
            ? "Everyone in HQ can read it"
            : `Only for who can open ${brain.name}`,
          fileId,
          // Everyone can read an open channel, so it is not theirs to take back.
          canTakeBack: !open,
        },
      });
    } catch (err) {
      await pages.remove(fileId);
      throw err;
    }
  };

  const review = async (threadKey, now) => {
    const reading = await take(threadKey, now);
    if (reading.length === 0) return;
    const place = await whoReads(db, threadKey);
    const words = reading.flatMap(wordsIn);
    // Nothing is saved when nobody could be told, or nowhere.
    if (place.brains.length === 0 || words.length === 0) {
      await settle(threadKey, reading);
      return;
    }

    const answer = await findNotes({
      complete,
      brains: place.brains,
      open: place.open,
      readers: place.readers.map((r) => r.name),
      today: iso(now).slice(0, 10),
      // Only of open brains. It could repeat what a private one says to everyone.
      known: search({
        query: words
          .map((w) => w.text)
          .join(" ")
          .slice(0, 2_000),
        allowedRepoIds: place.brains.filter((b) => b.open).map((b) => b.id),
        limit: 8,
      }),
      before: await beforeThem(threadKey, reading),
      words,
    });
    // Due again when there is no AI any more, or when this server is on its way out.
    if (!answer || stopped) return;
    for (const why of answer.refused)
      console.error("[brain] a note was not saved:", why);

    // The model chose where to save for the people who could read it until now. With
    // others, or with a brain that opened, it has to choose again.
    if (
      answer.notes.length > 0 &&
      !isDeepStrictEqual(await whoReads(db, threadKey), place)
    )
      return;
    // Before saving, so that a note is never there twice. If saving goes wrong it is
    // lost, and the words are still in the conversation.
    if (!(await settle(threadKey, reading))) return;
    saving = (async () => {
      for (const note of answer.notes)
        await publish(threadKey, place, note).catch((err) =>
          console.error("[brain] a note was not saved:", err.message),
        );
    })();
    await saving;
  };

  const round = async (now) => {
    const chats = await db.queryAll(
      "SELECT DISTINCT thread_key FROM messages WHERE brain_review <= ?",
      [iso(now)],
    );
    if (chats.length === 0 || !(await connected())) return;
    for (const { thread_key } of chats) {
      if (stopped) return;
      await review(thread_key, now).catch((err) =>
        console.error("[brain] a chat was not read:", err.message),
      );
    }
  };

  return {
    /** Someone wrote, changed or answered a message. What still waits in that
        conversation waits until it is quiet again, but not for ever: some channels
        never are. */
    async wrote(threadKey, messageId) {
      const now = Date.now();
      await db.exec(
        "UPDATE messages SET brain_review = ? WHERE id = ? OR (thread_key = ? AND brain_review < ? AND created_at > ?)",
        [
          iso(now + QUIET_MS),
          messageId,
          threadKey,
          READ,
          iso(now - LONGEST_MS),
        ],
      );
    },

    /** Reads the chats that are quiet by now, one after another. */
    async run(now = Date.now()) {
      running = running.catch(() => {}).then(() => round(now));
      return running;
    },

    start() {
      timer = setInterval(() => {
        void this.run().catch((err) => console.error("[brain]", err.message));
      }, EVERY_MS);
      timer.unref?.();
    },

    /** Saves nothing new from here on. Done when what is being saved is there and its
        people were told: a deploy could end the server between the two. */
    stop() {
      stopped = true;
      clearInterval(timer);
      return saving;
    },
  };
}
