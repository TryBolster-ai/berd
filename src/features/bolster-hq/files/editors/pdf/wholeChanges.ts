import { createPauses, isRefusal } from "../refusal";

/* Pages, the outline, attached files and signatures cannot be sent to others the way
   notes can. While others have the PDF open too, such a change saves the whole file, a
   moment after the last one, and they open it again. This keeps count of what such a
   save still has to bring. */

/** Someone who turns one page often turns another. */
const PAUSE_MS = 1_500;

/** @param save saves the file now, by calling `carry` */
export function createWholeChanges(save: () => void) {
  /** Only the whole file shows what this person changed. */
  let on = false;
  /** Goes up with everything they change, and how far that is in a file that was
      saved. */
  let edits = 0;
  let saved = 0;
  let problem: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pauses = createPauses();

  const isWaiting = () => on && edits > saved;
  const saveIn = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(save, ms);
  };

  return {
    /** Call for every change, of any kind. */
    count() {
      edits += 1;
    },
    /** From here on the notes no longer fit the pages that others see. */
    start() {
      on = true;
    },
    saveSoon: () => saveIn(PAUSE_MS),
    stopWaiting: () => clearTimeout(timer),
    /** Other bytes are on screen. */
    clear() {
      on = false;
      problem = null;
    },
    isOn: () => on,
    isWaiting,
    /** Why the last save did not work. */
    problem: () => problem,

    /** Sends the file until it has everything. What changes meanwhile goes too. */
    async carry(send: () => Promise<void>) {
      clearTimeout(timer);
      while (isWaiting()) {
        const upTo = edits;
        await send();
        saved = upTo;
      }
      problem = null;
      pauses.reset();
    },
    /** Sending did not work. Tries again, unless HQ said no. */
    failed(err: unknown) {
      const { message } = err as Error;
      problem = isRefusal(err)
        ? `Not saved. ${message}`
        : `Not saved yet. ${message}`;
      if (!isRefusal(err)) saveIn(pauses.next());
    },
  };
}
