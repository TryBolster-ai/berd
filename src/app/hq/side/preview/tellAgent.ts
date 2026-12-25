/** The end of what was printed is where it says why it stopped, and an agent reads no better
    for having all of it. */
const MOST_LETTERS = 4_000;

/** As a block of code. Its fence is longer than any in the output, or a part of what was
    printed would stand in the message as if the person had written it. */
function printed(log: string) {
  const end = log.slice(-MOST_LETTERS).trim();
  const longest = Math.max(
    2,
    ...Array.from(end.matchAll(/`+/g), ([ticks]) => ticks.length),
  );
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${end}\n${fence}`;
}

/* What "Give it to the agent" puts into the message box. Only what happened: what should be
   done about it is for the person to add. */

export const outputForAgent = (log: string) =>
  `This is what the app printed last:\n${printed(log)}`;

export const stopForAgent = (log: string) =>
  log.trim()
    ? `The app in .bolster/try.json stopped by itself. This is what it printed last:\n${printed(log)}`
    : "The app in .bolster/try.json stopped by itself and printed nothing.";

export const failureForAgent = (words: string) =>
  `The app in .bolster/try.json could not be shown beside our conversation: ${words}`;

/** It may be a server that the agent started itself, to try something. */
export const takenForAgent = (url: string) =>
  `Something already runs at ${url}, so this change cannot be shown beside our conversation. If you started it, end it.`;
