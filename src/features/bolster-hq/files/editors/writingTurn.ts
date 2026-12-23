/* One tab at a time writes into a file that several people have open. The server gives the
   turn to somebody else soon after it last heard from the tab that has it, so that nobody
   waits for a computer that went to sleep, see server/files/live.mjs.

   So a tab that has its turn says every two seconds that it is still at it. For somebody
   with a slow connection that keeps the turn while a large change is on its way. The others
   wait that long. They used to take the turn after 30 seconds, and then the large change
   counted for nothing, however often it was tried.

   It does not keep the turn for good. Something may never arrive, or the editor may have
   stopped, and the others have to go on.

   A tab that is too busy to say anything, for longer than the server waits, can lose its
   turn too. Then its changes only count if nobody else wrote meanwhile. */

const SAY_MS = 2_000;
/** How long an editor may have its turn and send nothing. It may first have to load a
    picture that somebody else put in. */
const IDLE_MS = 30_000;
/** How long one part may be on its way. Editors send at most about 1.6 MB at once. */
const PART_MS = 5 * 60_000;

/** @param say tells the server. It may fail, and then the next one may arrive. */
export function createWritingTurn(say: () => Promise<unknown>) {
  let timer: ReturnType<typeof setInterval> | null = null;
  /** When it got its turn, or when something it sent arrived. */
  let since = 0;
  let isSending = false;
  /** What is sent did not arrive before. It may be something that never does. */
  let isAgain = false;
  let isSaying = false;

  const fallSilent = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const tick = () => {
    const longest = isSending && !isAgain ? PART_MS : IDLE_MS;
    if (Date.now() - since > longest) return fallSilent();
    // One at a time, so that they do not pile up on a slow connection.
    if (isSaying) return;
    isSaying = true;
    void say()
      .catch(() => {})
      .finally(() => {
        isSaying = false;
      });
  };
  /** The tab has its turn. */
  const begin = () => {
    since = Date.now();
    isAgain = false;
    timer ??= setInterval(tick, SAY_MS);
  };

  return {
    begin,
    /** Something is on its way to the server, for the first time or once more. After it
        more may come, until `end`. */
    async during<T>(sending: Promise<T>) {
      if (!isAgain) begin();
      isSending = true;
      try {
        const answer = await sending;
        since = Date.now();
        isAgain = false;
        return answer;
      } catch (err) {
        isAgain = true;
        throw err;
      } finally {
        isSending = false;
      }
    },
    /** Nothing more is coming. */
    end() {
      fallSilent();
      isAgain = false;
    },
  };
}
