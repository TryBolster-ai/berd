/* A mention inside a message. The character before it must not be part of a word,
   or every email address would hold one. */
export const MENTION = /(^|[^\w@#/&.-])([@#][a-z0-9](?:[\w-]*[a-z0-9])?)/gi;

/** The agents a message names, each once. "@coder" used to be found in "@coderabbit"
    and in email addresses too. */
export function mentionedAgents<T extends { handle: string }>(
  text: string,
  agents: T[],
): T[] {
  const named = [...text.matchAll(MENTION)].map(([, , name]) =>
    agents.find((a) => a.handle.toLowerCase() === name.toLowerCase()),
  );
  return [...new Set(named)].filter((a) => a !== undefined);
}
