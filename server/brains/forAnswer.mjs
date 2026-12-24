/* Which company brains an agent may use for an answer.

   Everyone who can read the answer must be able to read what it was made from. It
   used to be enough that the person asking could, so an agent in an open channel gave
   away words from a brain that only that person could open.

   The same goes for everything else an agent looks up, see agents/lookups.mjs. */

/** The people who can read a conversation, or null when it is open to everyone or
    not known. The same people as canUserAccessThread in server/auth/auth.mjs. */
function readersOf({ channels }, threadKey) {
  const [kind, type, ...ids] = threadKey.split(":");
  if (kind === "dm" && type === "person") return ids;
  // The agent, then the one person who has this chat with it.
  if (kind === "dm" && type === "to-agent") return ids.slice(1);
  const channel = channels.find((c) => c.id === threadKey);
  return channel?.private ? channel.memberIds : null;
}

/** Everyone who can read an answer given in `threadKey`, or null when that is all of HQ
    or not known. In a conversation that whoever asks cannot read, nobody is known. */
export function readersOfAnswer(workspace, userId, threadKey) {
  const readers = readersOf(workspace, String(threadKey ?? ""));
  return readers?.includes(userId) ? readers : null;
}

/** Whether all of them may open something that is open to all, or only to its members. */
export const mayAllOpen = (readers, { private: isPrivate, memberIds }) =>
  !isPrivate || Boolean(readers?.every((id) => memberIds.includes(id)));

/**
 * A private brain counts only when every reader is in it. What is open to everyone
 * gets only open brains, also when all people of today are in a private one: whoever
 * joins later can read the answer too.
 *
 * A chat with an agent is one person's own, so there the agent may use all that this
 * person may read.
 *
 * @param userId who asks. In a conversation they cannot read themselves, nothing
 *   private is used
 * @param threadKey where the answer is posted. Without it that is unknown, and the
 *   answer counts as one for everyone
 */
export function brainIdsForAnswer(workspace, userId, threadKey) {
  const readers = readersOfAnswer(workspace, userId, threadKey);
  return workspace.connectedRepos
    .filter((r) => r.isBrain && mayAllOpen(readers, r))
    .map((r) => r.id);
}
