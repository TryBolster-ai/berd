import { idsByName, moveTo, sortByTime, timeOf } from "./directMessages.mjs";

/* A person's chat with an agent is stored under the ids of both, and only that person
   can read it, for as long as they may use the agent. To ask an agent together with
   others, people mention it in a channel.

   It used to be stored under the agent's id alone. Everyone who may use an agent
   shared one chat with it, so what someone asked an open agent, and what it answered,
   could be read by all of HQ. */

/* Not a longer form of the old name. During a deploy the old server goes on for some
   minutes, and it opens every name that starts like the old one to everyone who may
   use the agent. It opens this one to nobody. */
const PREFIX = "dm:to-agent:";
const OLD = "dm:agent:";
/* Where the old messages are that nobody can be found for. Nobody can open it. They used
   to stay under the old name, and were looked at again every hour: a new colleague with
   the name of someone who left got that person's chats. */
const LOST = "dm:agent-lost:";

const agentChatKey = (agentId, userId) => `${PREFIX}${agentId}:${userId}`;

/** The id of the agent someone has this chat with, or null when it is not theirs. */
export function agentInChat(threadKey, userId) {
  if (!threadKey.startsWith(PREFIX)) return null;
  const [agentId, person, ...more] = threadKey.slice(PREFIX.length).split(":");
  return person && person === userId && more.length === 0 ? agentId : null;
}

/** Whether someone with this id has ever written with an agent. */
export async function hasAgentChats(db, id) {
  const rows = await db.queryAll(
    `SELECT DISTINCT thread_key FROM messages WHERE thread_key LIKE '${PREFIX}%'`,
  );
  return rows.some(({ thread_key }) => agentInChat(thread_key, id) !== null);
}

/* An answer has an id with the moment it was asked for. One from an older version, or to
   a question that waited while someone was offline, has the moment it was there. */
const AT_ONCE_MS = 1_000;
/** Nearly every answer is there by then. */
const ANSWERED_MS = 10 * 60_000;

/**
 * Whom each answer was for, by its id. Null when that is not sure.
 *
 * @param messages all with one agent, as `{ id, at, isAnswer, person }`, where `person` is
 *   who wrote it or, for an answer in a chat of their own, who it was for
 */
function askersOf(messages) {
  const found = new Map();
  const everyone = new Set();
  /** Who waits for an answer, and since when. */
  const waiting = new Map();
  let last = null;

  const candidates = (at) => {
    if (!last || at - last.at <= AT_ONCE_MS) return [last?.person];
    const now = [...waiting].filter(([, since]) => at - since <= ANSWERED_MS);
    if (now.length > 0) return now.map(([person]) => person);
    // One more after an answer, or one that took very long.
    return at - last.at <= ANSWERED_MS ? [last.person] : [...everyone];
  };

  // A question comes before an answer from the same moment.
  for (const m of messages.toSorted(
    (a, b) => a.at - b.at || a.isAnswer - b.isAnswer,
  )) {
    if (!m.isAnswer) {
      waiting.set(m.person, m.at);
      everyone.add(m.person);
      last = m;
      continue;
    }
    let { person } = m;
    if (person === undefined) {
      const those = candidates(m.at);
      person = (those.length === 1 && those[0]) || null;
      found.set(m.id, person);
    }
    waiting.delete(person);
  }
  return found;
}

/* Gives everyone their part of the old shared chats, and is safe to repeat, also for two
   servers at once.

   A message goes to its author, and an agent's answer to whoever waited for one. What
   nobody can be found for goes where nobody can open it: an agent's words before anyone
   wrote, answers while two people waited for one, and messages by a name that no person
   or more than one has now, with the answers to them. Giving those to someone could show
   them a colleague's words as their own. The log says how many there are, and they are
   still in the database.

   Going back to the version before this shows the shared chats without what was moved,
   and after the next update everyone has theirs again.

   Runs when splitSharedConversations does, and returns whether anything moved. */
export async function splitAgentChats(db) {
  // A file belongs to whoever sent it, in whichever message it is.
  await db.exec(
    `UPDATE blob_objects
     SET channel_id = REPLACE(channel_id, '${OLD}', '${PREFIX}') || ':' || uploaded_by
     WHERE channel_id LIKE '${OLD}%' AND uploaded_by IN (SELECT id FROM users)`,
  );
  const lost = new Map();
  const moved = await db.transaction(async (tx) => {
    // Another server that does this waits here, and then finds nothing left.
    const old = await tx.queryAll(
      `SELECT * FROM messages WHERE thread_key LIKE '${OLD}%' ORDER BY id${tx.rowLock}`,
    );
    if (old.length === 0) return false;
    const idOf = await idsByName(tx);
    // An answer can come after its question was moved. The old server stores it when it
    // is done, and goes on beside this one during a deploy.
    const split = await tx.queryAll(
      `SELECT id, thread_key, is_agent, created_at FROM messages
       WHERE thread_key LIKE '${PREFIX}%' OR thread_key LIKE '${LOST}%'`,
    );
    const next = new Map();
    lost.clear();
    for (const [threadKey, messages] of Map.groupBy(old, (m) => m.thread_key)) {
      const agentId = threadKey.slice(OLD.length);
      const theirs = `${PREFIX}${agentId}:`;
      const event = (m, person) => ({
        id: m.id,
        at: timeOf(m),
        isAnswer: Boolean(m.is_agent),
        person,
      });
      const askers = askersOf([
        ...split
          .filter((m) => m.thread_key.startsWith(theirs))
          .map((m) => event(m, m.thread_key.slice(theirs.length))),
        ...split
          .filter((m) => m.thread_key === LOST + agentId)
          .map((m) => event(m, null)),
        ...messages.map((m) =>
          event(m, m.is_agent ? undefined : idOf(m.author)),
        ),
      ]);
      for (const m of messages) {
        const person = m.is_agent ? askers.get(m.id) : idOf(m.author);
        if (!person) lost.set(agentId, (lost.get(agentId) ?? 0) + 1);
        const to = person ? agentChatKey(agentId, person) : `${LOST}${agentId}`;
        next.set(to, [...(next.get(to) ?? []), m.id]);
      }
    }
    for (const [threadKey, ids] of next) {
      await moveTo(tx, threadKey, ids);
      await sortByTime(tx, threadKey);
    }
    return true;
  });
  for (const [agentId, count] of lost)
    console.log(
      `[bolster-hq-server] ${count} old messages with the agent ${agentId} belong to nobody that can be told, so nobody can open them. They are kept as ${LOST}${agentId}`,
    );
  return moved;
}
