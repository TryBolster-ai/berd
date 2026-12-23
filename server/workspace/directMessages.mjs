/* A conversation between two people is stored under both their ids, and only they
   can read it.

   It used to be stored under one person's id. Everyone who wrote to that person
   shared one conversation, every signed-in person could read it, and the person
   written to had to open themselves to find it. */

const PREFIX = "dm:person:";
const FILE = /brain-blob:\/\/(blob_[0-9a-f]+)/g;

export const isDirectKey = (threadKey) => String(threadKey).startsWith(PREFIX);

export const directKey = (a, b) => PREFIX + [a, b].sort().join(":");

export function isInDirect(threadKey, userId) {
  const people = threadKey.slice(PREFIX.length).split(":");
  return (
    people.length === 2 &&
    people.includes(userId) &&
    threadKey === directKey(people[0], people[1])
  );
}

/** Whether a new person may have this id. Everything that a former colleague wrote or
    was given is stored under theirs, so it is never used again. */
export async function isUnusedPersonId(db, id) {
  if (String(id).includes(":")) return false;
  const rows = await db.queryAll(
    `SELECT DISTINCT thread_key FROM messages WHERE thread_key LIKE '${PREFIX}%'`,
  );
  const removed = await db.queryOne(
    "SELECT id FROM removed_people WHERE id = ?",
    [id],
  );
  return (
    !removed &&
    // People removed before that was written down can still be told by these.
    !rows.some(({ thread_key }) =>
      thread_key.slice(PREFIX.length).split(":").includes(id),
    )
  );
}

/* Moves conversations out of the old shared ones, and is safe to repeat.
   A message goes to its author and the person it was sent to. What that person
   wrote there themselves goes with it only when one other person took part, since
   otherwise nobody can tell whom it was for. Those, and messages by names that
   match nobody, go where only the person written to can read them.

   Runs at the start and again later, because during a deploy the old server still
   takes messages for a while and stores them the old way. Returns whether anything
   moved. */
export async function splitSharedConversations(db) {
  const old = (
    await db.queryAll(
      `SELECT * FROM messages WHERE thread_key LIKE '${PREFIX}%' ORDER BY thread_key, sort_order`,
    )
  ).filter((m) => !m.thread_key.slice(PREFIX.length).includes(":"));
  if (old.length === 0) return false;

  const people = await db.queryAll("SELECT id, name FROM users");
  const idOf = (name) => {
    const matches = people.filter((p) => p.name === name);
    return matches.length === 1 ? matches[0].id : null;
  };
  const threads = Map.groupBy(old, (m) => m.thread_key);

  await db.transaction(async (tx) => {
    const changed = new Set();
    for (const [threadKey, messages] of threads) {
      const owner = threadKey.slice(PREFIX.length);
      const authors = messages
        .filter((m) => !m.is_agent)
        .map((m) => idOf(m.author));
      const others = new Set(authors.filter((id) => id !== owner));
      const onlyOther =
        others.size === 1 && !others.has(null) ? [...others][0] : null;
      let asker = onlyOther;
      for (const m of messages) {
        const author = m.is_agent ? asker : idOf(m.author);
        const other = author && author !== owner ? author : onlyOther;
        // An agent answers whoever wrote before it.
        if (!m.is_agent) asker = other;
        const next = directKey(owner, other ?? owner);
        await tx.exec("UPDATE messages SET thread_key = ? WHERE id = ?", [
          next,
          m.id,
        ]);
        for (const [, file] of `${m.body} ${m.replies_json}`.matchAll(FILE))
          await tx.exec(
            "UPDATE blob_objects SET channel_id = ? WHERE id = ? AND channel_id = ?",
            [next, file, threadKey],
          );
        changed.add(next);
      }
    }
    for (const threadKey of changed) await sortByTime(tx, threadKey);
  });
  return true;
}

/* Two halves of a conversation each counted from zero. Message ids hold the time
   they were written, and nothing else does. */
async function sortByTime(tx, threadKey) {
  const rows = await tx.queryAll(
    "SELECT id, sort_order, created_at FROM messages WHERE thread_key = ?",
    [threadKey],
  );
  const time = ({ id, created_at }) =>
    Number(id.match(/\d{13}/)?.[0]) || Date.parse(created_at) || 0;
  rows.sort((a, b) => time(a) - time(b) || a.sort_order - b.sort_order);
  for (const [i, { id }] of rows.entries())
    await tx.exec("UPDATE messages SET sort_order = ? WHERE id = ?", [i, id]);
}
