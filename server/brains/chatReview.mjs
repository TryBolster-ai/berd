import crypto from "node:crypto";
import { canUserAccessThread, isOpenThread } from "../auth/auth.mjs";
import { brainIdsForAnswer } from "../shared/brains/forAnswer.mjs";
import { findNotes } from "./reviewer.mjs";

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
/** Of one chat at a time. The rest follows an hour later. */
const MAX_LETTERS = 60_000;

const iso = (ms) => new Date(ms).toISOString();

/** What people wrote in a message and in the thread under it. */
const wordsIn = (row) =>
  [
    { author: row.author, text: row.body, isAgent: Boolean(row.is_agent) },
    ...JSON.parse(row.replies_json || "[]"),
  ]
    .filter((w) => !w.isAgent)
    // Some old replies hold something else than text.
    .map((w) => ({
      author: w.author,
      text: String(w.text ?? "").slice(0, MAX_LETTERS),
    }));

const lettersIn = (words) => words.reduce((sum, w) => sum + w.text.length, 0);

const pathFor = (title, now) => {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  // Always a new page. Writing to a path replaces the whole document that is there.
  const end = crypto.randomBytes(3).toString("hex");
  return `notes/${[iso(now).slice(0, 10), slug, end].filter(Boolean).join("-")}.md`;
};

/**
 * `messages.brain_review` holds when a message is to be read, and nothing once it was.
 *
 * @param complete asks a model
 * @param connected whether there is one to ask. Until then chats wait
 * @param search finds documents in brains
 * @param save writes a document to a brain and returns the id of its page
 * @param post puts a message in a conversation, for those who can read it
 */
export function createChatReview({
  db,
  complete,
  connected,
  search,
  save,
  post,
}) {
  let timer = null;
  let running = Promise.resolve();

  /** Takes what is due, so that no other server reads it too. It is due again if this
      one does not get to the end. The wait grows with the age of the chat, so one
      that no model accepts is not sent every hour for good. */
  const take = async (threadKey, now) => {
    const newest = await db.queryOne(
      "SELECT MAX(created_at) AS at FROM messages WHERE thread_key = ? AND brain_review IS NOT NULL",
      [threadKey],
    );
    const wait = Math.max(HOUR_MS, now - Date.parse(newest?.at ?? iso(now)));
    const rows = await db.queryAll(
      "UPDATE messages SET brain_review = ? WHERE thread_key = ? AND brain_review <= ? RETURNING *",
      [iso(now + wait), threadKey, iso(now)],
    );
    return rows.sort((a, b) => a.sort_order - b.sort_order);
  };

  /** Unless its words changed meanwhile. Then it is read once more. */
  const done = async (rows) => {
    for (const { id, body, replies_json } of rows)
      await db.exec(
        "UPDATE messages SET brain_review = NULL WHERE id = ? AND body = ? AND replies_json = ?",
        [id, body, replies_json],
      );
  };

  /** Those that everyone in the conversation may read, as for an agent's answer there.
      Nobody finds out here about a brain that is closed to them. */
  const brainsFor = (workspace, userId, threadKey) => {
    const ids = brainIdsForAnswer(workspace, userId, threadKey);
    return workspace.connectedRepos
      .filter((r) => ids.includes(r.id))
      .map((r) => ({
        id: r.id,
        name: r.name,
        open: !r.private,
        readers: r.private
          ? `only ${workspace.people
              .filter((p) => r.memberIds.includes(p.id))
              .map((p) => `${p.name} (${p.role})`)
              .join(", ")}`
          : "everyone in the company",
      }));
  };

  const review = async (threadKey, now) => {
    // Not those before them, which were read, or written when nobody knew.
    const due = await take(threadKey, now);
    if (due.length === 0) return;
    // Read for each, because who may see what can change while a model thinks.
    const workspace = await db.loadWorkspaceSnapshot();
    // Nothing is saved when nobody could be told: the channel is gone, or the person
    // may no longer use the agent.
    const reader = workspace.people.find((p) =>
      canUserAccessThread(workspace, threadKey, p.id),
    );
    if (!reader) return done(due);
    const brains = brainsFor(workspace, reader.id, threadKey);
    if (brains.length === 0) return done(due);
    const open = isOpenThread(workspace, threadKey);

    const reading = [];
    let letters = 0;
    for (const row of due) {
      letters += lettersIn(wordsIn(row));
      if (reading.length > 0 && letters > MAX_LETTERS) break;
      reading.push(row);
    }
    const words = reading.flatMap(wordsIn);
    if (words.length === 0) return done(reading);

    const notes = await findNotes({
      complete,
      brains,
      open,
      // Only of open brains. It could repeat what a private one says to everyone.
      known: search({
        query: words
          .map((w) => w.text)
          .join(" ")
          .slice(0, 2_000),
        allowedRepoIds: brains.filter((b) => b.open).map((b) => b.id),
        limit: 8,
      }),
      words,
    });
    if (!notes) return;

    for (const { brainId, title, text } of notes) {
      const brain = brains.find((b) => b.id === brainId);
      const fileId = await save({
        repoId: brainId,
        relPath: pathFor(title, now),
        title,
        content: text,
      });
      await post(threadKey, {
        author: "Bolster HQ",
        badge: "Agent",
        isAgent: true,
        text: open
          ? "Saved to the company brain. If it is not right, change or delete the page."
          : "Saved to the company brain, without saying who wrote it. If others should not see it, delete the page.",
        card: {
          title,
          sub: brain.open
            ? "Everyone in HQ can read it"
            : `Only for who can open ${brain.name}`,
          fileId,
        },
      });
    }
    await done(reading);
  };

  const round = async (now) => {
    const chats = await db.queryAll(
      "SELECT DISTINCT thread_key FROM messages WHERE brain_review <= ?",
      [iso(now)],
    );
    if (chats.length === 0 || !(await connected())) return;
    for (const { thread_key } of chats)
      await review(thread_key, now).catch((err) =>
        console.error("[brain] a chat was not read:", err.message),
      );
  };

  return {
    /** Someone wrote, changed or answered a message. What still waits in that
        conversation waits until it is quiet again, but not for ever: some channels
        never are. */
    async wrote(threadKey, messageId) {
      const now = Date.now();
      await db.exec(
        "UPDATE messages SET brain_review = ? WHERE id = ? OR (thread_key = ? AND brain_review IS NOT NULL AND created_at > ?)",
        [iso(now + QUIET_MS), messageId, threadKey, iso(now - LONGEST_MS)],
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
    stop: () => clearInterval(timer),
  };
}
