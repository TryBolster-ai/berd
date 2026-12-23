import { byTime, idsByName, sortByTime } from "./directMessages.mjs";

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

const agentChatKey = (agentId, userId) => `${PREFIX}${agentId}:${userId}`;

/** Whose chat this is and with which agent, or null for any other conversation. */
export function chatWithAgent(threadKey) {
  if (!threadKey?.startsWith(PREFIX)) return null;
  const [agentId, userId, ...more] = threadKey.slice(PREFIX.length).split(":");
  return agentId && userId && more.length === 0 ? { agentId, userId } : null;
}

/** The id of the agent someone has this chat with, or null when it is not theirs. */
export function agentInChat(threadKey, userId) {
  const chat = chatWithAgent(threadKey);
  return chat?.userId === userId ? chat.agentId : null;
}

/** Whether someone with this id has ever written with an agent. */
export async function hasAgentChats(db, id) {
  const rows = await db.queryAll(
    `SELECT DISTINCT thread_key FROM messages WHERE thread_key LIKE '${PREFIX}%'`,
  );
  return rows.some(({ thread_key }) => agentInChat(thread_key, id) !== null);
}

/* Gives everyone their part of the old shared chats, and is safe to repeat.
   A message goes to its author. An agent's answer goes to whoever wrote before it: its
   id holds the moment it was asked for, so in order of time it follows its question,
   also when the answer to someone else came first.

   What nobody can be found for stays under the old name, where nobody can open it: an
   agent's words before anyone wrote, and messages by a name that no person or more
   than one has now, with the answers to them. Giving those to someone could show them
   a colleague's words as their own.

   Runs when splitSharedConversations does, and returns whether anything moved. */
export async function splitAgentChats(db) {
  // A file belongs to whoever sent it, in whichever message it is.
  await db.exec(
    `UPDATE blob_objects
     SET channel_id = REPLACE(channel_id, '${OLD}', '${PREFIX}') || ':' || uploaded_by
     WHERE channel_id LIKE '${OLD}%' AND uploaded_by IN (SELECT id FROM users)`,
  );
  const old = await db.queryAll(
    `SELECT * FROM messages WHERE thread_key LIKE '${OLD}%'`,
  );
  if (old.length === 0) return false;

  const idOf = await idsByName(db);
  const changed = new Set();
  await db.transaction(async (tx) => {
    for (const [threadKey, messages] of Map.groupBy(old, (m) => m.thread_key)) {
      let asker = null;
      for (const m of byTime(messages)) {
        if (!m.is_agent) asker = idOf(m.author);
        if (!asker) continue;
        const next = agentChatKey(threadKey.slice(OLD.length), asker);
        await tx.exec("UPDATE messages SET thread_key = ? WHERE id = ?", [
          next,
          m.id,
        ]);
        changed.add(next);
      }
    }
    for (const threadKey of changed) await sortByTime(tx, threadKey);
  });
  return changed.size > 0;
}
