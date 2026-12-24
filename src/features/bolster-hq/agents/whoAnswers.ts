import { MENTION, mentionedAgents } from "../chat/mentionPattern";
import { agentOfThread } from "../lib/directMessages";

/** An agent to ask about a message. */
export interface Asked {
  agentId: string;
  /** False when it only seems to be meant. Then it may stay quiet, and nobody is told
      when it does not answer. */
  addressed: boolean;
}

/**
 * Which agents answer something a person writes:
 *
 * - in a chat with an agent, that agent
 * - otherwise every agent that is mentioned, one after another. It used to be only the
 *   first
 * - otherwise the agent this person was just talking with, so that nobody has to write
 *   its name in every message. In a channel that ends when somebody else writes. It ends
 *   everywhere with a message to someone, such as "@ben look"
 *
 * @param agents those this person may use
 * @param before what was said in the same place, oldest first. In a thread that starts
 *   with the message it is under
 */
export function whoAnswers({
  text,
  threadKey,
  inThread = false,
  agents,
  before,
  me,
}: {
  text: string;
  threadKey: string;
  inThread?: boolean;
  agents: { id: string; handle: string }[];
  before: { author: string; isAgent: boolean }[];
  me: string;
}): Asked[] {
  const own = agentOfThread(threadKey);
  if (own)
    return agents
      .filter((a) => a.id === own)
      .map((a) => ({ agentId: a.id, addressed: true }));
  const mentioned = mentionedAgents(text, agents);
  if (mentioned.length > 0)
    return mentioned.map((a) => ({ agentId: a.id, addressed: true }));
  if ([...text.matchAll(MENTION)].some(([, , name]) => name.startsWith("@")))
    return [];

  const isMine = (m: { author: string; isAgent: boolean }) =>
    !m.isAgent && m.author === me;
  const last = before.findLast((m) => !isMine(m));
  const agent = last?.isAgent && agents.find((a) => a.handle === last.author);
  const lastPerson = before.findLast((m) => !m.isAgent);
  return agent && (inThread || (lastPerson && isMine(lastPerson)))
    ? [{ agentId: agent.id, addressed: false }]
    : [];
}
