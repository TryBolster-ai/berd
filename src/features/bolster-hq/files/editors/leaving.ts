/* A file goes on being saved after its editor closed. Someone who comes right back
   would load it as it was before that, and then clash with themselves. */

/** Without a connection it can take forever. The one who waits then hears so by
    loading the file. */
const LONGEST_MS = 5_000;

const leaving = new Map<string, Promise<unknown>>();

/** Call when an editor closes, with what it still has to do. */
export function finishLater(fileId: string, work: Promise<unknown>) {
  const all = Promise.allSettled([leaving.get(fileId), work]);
  leaving.set(fileId, all);
  void all.then(() => {
    if (leaving.get(fileId) === all) leaving.delete(fileId);
  });
}

/** Call before loading a file. */
export async function whenFinished(fileId: string) {
  const work = leaving.get(fileId);
  if (!work) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const enough = new Promise((resolve) => {
    timer = setTimeout(resolve, LONGEST_MS);
  });
  await Promise.race([work, enough]);
  clearTimeout(timer);
}
