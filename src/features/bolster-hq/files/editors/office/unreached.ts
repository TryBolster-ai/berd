import { OfficeProblem } from "./conversation";
import { isUnreachable, ListOver } from "./list";

/* When something does not come that a file needs to open: HQ's server is starting again,
   the connection broke off, or a new version of HQ went out and a script of the old one is
   gone. Nothing is wrong with the file then. It used to say all the same that the file
   could not be opened, and sometimes to offer the last saved version, or it went on opening
   for a minute and a half. Now it is loaded again by itself for a while.

   Not for a file that stops the editor. That would only stop it again. */

const PROBLEM =
  "HQ or its editors could not be reached. Check your connection, then try again.";

export const unreached = () => new OfficeProblem("unreached", PROBLEM);

/** Also when the frame says so, see office/src/conversation.js. */
export const isUnreached = (err: unknown) =>
  err instanceof OfficeProblem && err.code === "unreached";

/** For what the page asks HQ while a file opens. What HQ says no to stays as it is, and so
    does a list that is over. */
export const reaching = <T>(asked: Promise<T>) =>
  asked.catch((err) => {
    const isAnswer = err instanceof ListOver || !isUnreachable(err);
    throw isAnswer ? err : unreached();
  });

/** HQ is back in seconds after it stopped, and a release takes a little longer. Whoever
    still waits then should hear why. */
const KEEP_TRYING_MS = 30_000;
const FIRST_PAUSE_MS = 1_000;

export type Patience = ReturnType<typeof createPatience>;

/** How often it is worth loading a file again. */
export function createPatience() {
  let since: number | null = null;
  let pause = FIRST_PAUSE_MS;
  return {
    /** Waits before the next time, twice as long as before the last one.
        @returns whether there should be a next time */
    async next() {
      since ??= Date.now();
      if (Date.now() - since > KEEP_TRYING_MS) return false;
      await new Promise((resolve) => setTimeout(resolve, pause));
      pause *= 2;
      return true;
    },
    /** The next time has nothing to do with the last one. */
    renew() {
      since = null;
      pause = FIRST_PAUSE_MS;
    },
  };
}
