import type { HqFile } from "./types";

/* Answers from the server overtake each other. Someone changes a cell, a colleague
   changes the next one, and the answer to the first comes last: it does not have the
   second yet, and the screen went on showing the old cell until something else changed
   in that row.

   No answer says how old it is. But one that was asked for after everything on screen had
   arrived is newer than that, and for any other the file has to be asked for again. */

let clock = 0;
const askedAt = new WeakMap<object, number>();
const shownAt = new Map<string, number>();

/** Remembers when an answer was asked for, for the files in it and for the list. Call it
    in the moment of asking. */
export async function dated<T extends HqFile[] | HqFile>(
  answer: Promise<T>,
): Promise<T> {
  clock += 1;
  const now = clock;
  const files = await answer;
  askedAt.set(files, now);
  if (Array.isArray(files)) for (const f of files) askedAt.set(f, now);
  return files;
}

/** The screen shows this file now, or shows that it is gone. */
export function nowShown(id: string) {
  clock += 1;
  shownAt.set(id, clock);
}

/** Whether the screen may show something newer of a file than this answer has. What did
    not come from an answer is what someone just did here. */
export const mayBeOld = (id: string, answer: object) =>
  (askedAt.get(answer) ?? clock) < (shownAt.get(id) ?? 0);
