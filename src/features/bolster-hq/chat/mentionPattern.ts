/* A mention inside a message. The character before it must not be part of a word,
   or every email address would hold one. */
export const MENTION = /(^|[^\w@#/&.-])([@#][a-z0-9](?:[\w-]*[a-z0-9])?)/gi;

/** The first agent a message names. "@coder" used to be found in "@coderabbit"
    and in email addresses too. */
export function mentionedAgent<T extends { handle: string }>(
  text: string,
  agents: T[],
): T | undefined {
  for (const match of text.matchAll(MENTION)) {
    const token = match[2].toLowerCase();
    const agent = agents.find((a) => a.handle.toLowerCase() === token);
    if (agent) return agent;
  }
  return undefined;
}
