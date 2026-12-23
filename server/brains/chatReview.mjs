import crypto from "node:crypto";
import {
  canUserAccessThread,
  getAuthorizedBrainRepoIdsForUser,
} from "../auth/auth.mjs";
import { chatWithAgent } from "../workspace/agentChats.mjs";
import { findNotes } from "./reviewer.mjs";

/* Everything people work on should end up in the company brain, also what they only
   write to an agent in private. So a model reads such a chat once it is quiet, and
   saves what is useful to others. The person is told in the chat, with the page, and
   can delete it.

   An agent used to save from a private chat by itself, in the middle of it and
   without anyone looking at whether others may know. In a chat of one person's own
   it no longer can.

   What it leaves alone:
   - What the agent answered. That can be made from brains and files that only this
     person may open, and nobody can tell from the words.
   - Files people send, of which it only sees the name.
   - Channels and messages between people.
   - Chats from before this existed. Nobody had said that they would be read. */

const EVERY_MS = 5 * 60_000;
/** A chat is read as a whole and not in the middle of a thought. */
const QUIET_MS = 15 * 60_000;
const HOUR_MS = 3_600_000;
/** Of one chat at a time. The rest follows an hour later. */
const MAX_LETTERS = 60_000;

const iso = (ms) => new Date(ms).toISOString();

/** What the person wrote in a message and in the thread under it. */
const wordsIn = (row) =>
  [
    row.is_agent ? null : row.body,
    ...JSON.parse(row.replies_json || "[]")
      .filter((r) => !r.isAgent)
      .map((r) => r.text),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_LETTERS);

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

  const brainsOf = (workspace, userId) => {
    const ids = getAuthorizedBrainRepoIdsForUser(workspace, userId);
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

  const review = async (workspace, threadKey, now) => {
    // Not those before them, which were read, or written when nobody knew.
    const due = await take(threadKey, now);
    if (due.length === 0) return;
    const { agentId, userId } = chatWithAgent(threadKey);
    const brains = brainsOf(workspace, userId);
    // Nothing is saved from someone who could not be told.
    if (
      brains.length === 0 ||
      !canUserAccessThread(workspace, threadKey, userId)
    )
      return done(due);

    const reading = [];
    let letters = 0;
    for (const row of due) {
      letters += wordsIn(row).length;
      if (reading.length > 0 && letters > MAX_LETTERS) break;
      reading.push(row);
    }
    const words = reading.map(wordsIn).filter(Boolean);
    if (words.length === 0) return done(reading);

    const notes = await findNotes({
      complete,
      userId,
      brains,
      // Only of open brains. It could repeat what a private one says to everyone.
      known: search({
        query: words.join(" ").slice(0, 2_000),
        allowedRepoIds: brains.filter((b) => b.open).map((b) => b.id),
        limit: 8,
      }),
      words,
    });
    if (!notes) return;

    const agent = workspace.agents.find((a) => a.id === agentId);
    for (const { brainId, title, text } of notes) {
      const brain = brains.find((b) => b.id === brainId);
      const fileId = await save({
        repoId: brainId,
        relPath: pathFor(title, now),
        title,
        content: text,
      });
      await post(threadKey, {
        author: agent.handle,
        badge: "Agent",
        isAgent: true,
        text: "I saved this to the company brain, without your name. If others should not see it, delete the page.",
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
    const workspace = await db.loadWorkspaceSnapshot();
    for (const { thread_key } of chats)
      await review(workspace, thread_key, now).catch((err) =>
        console.error("[brain] a chat was not read:", err.message),
      );
  };

  return {
    /** Someone wrote, changed or answered a message. All that still waits in that chat
        waits until it is quiet again. */
    async wrote(threadKey, messageId) {
      if (!chatWithAgent(threadKey)) return;
      await db.exec(
        "UPDATE messages SET brain_review = ? WHERE id = ? OR (thread_key = ? AND brain_review IS NOT NULL)",
        [iso(Date.now() + QUIET_MS), messageId, threadKey],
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
