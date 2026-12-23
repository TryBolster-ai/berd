/* What the sidebar opens ("person:ana" or "agent:coder") is not where a
   conversation is stored. One between two people is stored under both their ids,
   so that both find it and nobody else can. The server applies the same rule in
   server/workspace/directMessages.mjs. */

export function dmThreadKey(dmId: string, currentUserId: string): string {
  if (!dmId.startsWith("person:")) return `dm:${dmId}`;
  const pair = [dmId.slice("person:".length), currentUserId].sort();
  return `dm:person:${pair.join(":")}`;
}

/** Where a conversation saved by an older version belongs now. It was stored under
    the other person's id alone. */
export function currentThreadKey(key: string, currentUserId: string): string {
  const [kind, type, ...ids] = key.split(":");
  return kind === "dm" && type === "person" && ids.length === 1
    ? dmThreadKey(`person:${ids[0]}`, currentUserId)
    : key;
}
