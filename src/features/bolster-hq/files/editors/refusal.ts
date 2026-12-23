import { HqServerError } from "../../platform/bridge";

/**
 * Whether the server looked at what it was asked and said no, so that asking the same
 * again helps nobody.
 *
 * Everything else passes by itself: a lost connection, a server that has too much to
 * do, and what stands in for HQ and answers while a new version of it starts.
 */
export const isRefusal = (err: unknown): err is HqServerError =>
  err instanceof HqServerError &&
  err.status < 500 &&
  err.status !== 408 &&
  err.status !== 429;

const FIRST_MS = 3_000;
const LONGEST_MS = 30_000;
const GROWTH = 1.5;

/** How long to wait before each next try: a little longer every time, so that a large
    file is not sent over and over to a server that cannot take it. */
export function createPauses() {
  let next = FIRST_MS;
  return {
    next() {
      const now = next;
      next = Math.min(next * GROWTH, LONGEST_MS);
      return now;
    },
    /** It worked. */
    reset() {
      next = FIRST_MS;
    },
  };
}
