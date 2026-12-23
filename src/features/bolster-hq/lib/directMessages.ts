/* What the sidebar opens ("person:ana" or "agent:coder") is not where a
   conversation is stored. One between two people is stored under both their ids,
   so that both find it and nobody else can. One with an agent is stored under the
   agent's id and the person's, who is the only one to read it: to ask an agent
   together with others, people use a channel. The server applies the same rules in
   server/workspace/directMessages.mjs and agentChats.mjs. */

const TO_AGENT = "dm:to-agent:";

export function dmThreadKey(dmId: string, currentUserId: string): string {
  const [type, id] = dmId.split(":");
  return type === "agent"
    ? `${TO_AGENT}${id}:${currentUserId}`
    : `dm:person:${[id, currentUserId].sort().join(":")}`;
}

/** The id of the agent a conversation is with, if it is a chat with an agent. */
export const agentOfThread = (threadKey: string): string | undefined =>
  threadKey.startsWith(TO_AGENT) ? threadKey.split(":")[2] : undefined;

/** Where a conversation saved by an older version belongs now. It was stored under
    the id of the other person, or of the agent, alone. */
export function currentThreadKey(key: string, currentUserId: string): string {
  const [kind, type, ...ids] = key.split(":");
  return kind === "dm" &&
    (type === "person" || type === "agent") &&
    ids.length === 1
    ? dmThreadKey(`${type}:${ids[0]}`, currentUserId)
    : key;
}
