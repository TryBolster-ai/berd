/* Postgres reports trouble as a five-character class, and Node reports a lost
   connection by name. */
const TROUBLE =
  /^(08|40|53|57|58)[0-9A-Z]{3}$|^(ECONN|EPIPE|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH)/;
const LOST =
  /connection terminated|timeout exceeded when trying to connect|too many clients|pool after calling end/i;

/** Two people's changes crossed. Doing one again works, or says what is wrong:
    when both added the same thing, the second time finds it there. */
export const isCrossed = (err) =>
  ["40P01", "40001", "23505"].includes(err?.code);

/**
 * Whether the database could not be used just now.
 *
 * It used to be answered like a mistake in the request, and a browser throws away
 * a change that was a mistake. A restart of the database could so empty the queue
 * of someone coming back online.
 */
export const isDatabaseTrouble = (err) =>
  TROUBLE.test(err?.code ?? "") || LOST.test(err?.message ?? "");
