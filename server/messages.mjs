import { canUserAccessAgent } from "./auth/auth.mjs";

/* What the server accepts as a message. The browser sends the author's name and a
   whole object, so both are checked here: the name comes from the session, and
   only known fields are kept. A reply that was not text used to break the page of
   everyone who opened its thread.

   An agent's answer is still sent by the browser of the person who asked, so
   someone set on it can write words for an agent they may use. */

const text = (value, max = 200) =>
  typeof value === "string" ? value.slice(0, max) : undefined;
const personOf = (snapshot, userId) =>
  snapshot?.people?.find((p) => p.id === userId);

/** Who a post is from, or null when the person may not speak as that agent or is
    not in HQ any more. */
function authorOf(snapshot, userId, post) {
  if (post.isAgent) {
    const agent = snapshot?.agents?.find((a) => a.handle === post.author);
    if (userId && !canUserAccessAgent(agent, userId)) return null;
    return { author: text(post.author) ?? "Agent", isAgent: true };
  }
  // Without sign-in, as on one person's own computer, the name is taken as given.
  const person = userId ? personOf(snapshot, userId) : null;
  if (userId && !person) return null;
  return {
    author: person?.name ?? text(post.author) ?? "You",
    badge: person?.role,
    isAgent: false,
  };
}

const usable = (post) =>
  Boolean(text(post?.id)) &&
  typeof post.text === "string" &&
  post.text.trim() !== "";

export function acceptMessage(snapshot, userId, post) {
  if (!usable(post)) return { status: 400, error: "A message needs text" };
  const from = authorOf(snapshot, userId, post);
  if (!from) return { status: 403, error: "You cannot post under that name" };
  const { card } = post;
  return {
    message: {
      id: text(post.id),
      badge: text(post.badge),
      time: text(post.time),
      text: post.text,
      card:
        card && typeof card === "object"
          ? {
              ...card,
              title: String(card.title ?? ""),
              sub: String(card.sub ?? ""),
            }
          : undefined,
      reactions: [],
      replies: [],
      deliveryStatus: "sent",
      ...JSON.parse(JSON.stringify(from)),
    },
  };
}

export function acceptReply(snapshot, userId, post) {
  if (!usable(post)) return { status: 400, error: "A reply needs text" };
  const from = authorOf(snapshot, userId, post);
  if (!from) return { status: 403, error: "You cannot post under that name" };
  return {
    reply: {
      id: text(post.id),
      author: from.author,
      isAgent: from.isAgent,
      time: text(post.time) ?? "",
      text: post.text,
      deliveryStatus: "sent",
    },
  };
}

/** Messages hold their author's name and not an id, so after a name change people
    can no longer edit what they wrote under the old one. */
export function isAuthor(snapshot, userId, row) {
  if (!userId) return true;
  return !row.is_agent && personOf(snapshot, userId)?.name === row.author;
}

/** The changes a person may make, or null when they are not theirs to make. */
export function acceptPatch(snapshot, userId, row, patch) {
  const allowed = {};
  if (patch.text !== undefined) {
    if (typeof patch.text !== "string" || !patch.text.trim()) return null;
    if (!isAuthor(snapshot, userId, row)) return null;
    // Always marked, so nobody can change their words unnoticed.
    Object.assign(allowed, { text: patch.text, edited: true });
  }
  for (const key of ["pinned", "saved", "muted"])
    if (patch[key] !== undefined) allowed[key] = Boolean(patch[key]);
  for (const key of ["reminder", "taskId"])
    if (patch[key] !== undefined) allowed[key] = text(patch[key]) ?? null;
  return allowed;
}

/* Each reaction holds who gave it. It used to hold only a number and one "mine",
   so everyone saw another person's reaction as their own. Older ones keep their
   number, but nobody knows whose they were. */

export const reactionsSeenBy = (reactions, userId) =>
  reactions.map(({ label, count, by = [] }) => ({
    label,
    count,
    mine: by.includes(userId),
  }));

/** Adds or removes one person's reaction. Repeating it changes nothing. */
export function react(reactions, userId, label, on) {
  const now = reactions.find((r) => r.label === label);
  const by = now?.by ?? [];
  if (by.includes(userId) === on) return reactions;
  const next = {
    label,
    count: (now?.count ?? 0) + (on ? 1 : -1),
    by: on ? [...by, userId] : by.filter((id) => id !== userId),
  };
  return (
    now ? reactions.map((r) => (r === now ? next : r)) : [...reactions, next]
  ).filter((r) => r.count > 0);
}

const FILE = /brain-blob:\/\/(blob_[0-9a-f]+)/g;
const filesIn = (value) =>
  new Set([...String(value ?? "").matchAll(FILE)].map((m) => m[1]));

/* Deletes the files a message no longer has, once no other message has them.
   Only files their sender put there: whoever deletes the message, or for a file in
   a reply, the author of that reply. Writing someone else's file into a message
   and deleting that message must not delete their file. */
export async function deleteDroppedFiles({
  db,
  blobs,
  before,
  after,
  userId,
  replies = [],
  people = [],
}) {
  const kept = filesIn(after);
  const all = [before, ...replies.map((r) => r.text)];
  for (const id of new Set(all.flatMap((part) => [...filesIn(part)]))) {
    if (kept.has(id)) continue;
    const used = await db.queryOne(
      "SELECT id FROM messages WHERE body LIKE ? OR replies_json LIKE ?",
      [`%${id}%`, `%${id}%`],
    );
    const file = await db.queryOne(
      "SELECT category, uploaded_by FROM blob_objects WHERE id = ?",
      [id],
    );
    if (used || file?.category !== "chat") continue;
    const sender = people.find((p) => p.id === file.uploaded_by)?.name;
    const sentInReply = replies.some(
      (r) => !r.isAgent && r.author === sender && filesIn(r.text).has(id),
    );
    if (userId && file.uploaded_by !== userId && !sentInReply) continue;
    await blobs.deleteBlob(id);
  }
}

/** True when a resend of the same message, and not someone replacing another's. */
export function mayResend(snapshot, userId, row, threadKey, message) {
  if (row.thread_key !== threadKey) return false;
  return row.is_agent
    ? message.isAgent && row.author === message.author
    : !message.isAgent && isAuthor(snapshot, userId, row);
}
