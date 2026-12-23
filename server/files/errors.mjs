import { isDatabaseTrouble } from "../db/errors.mjs";

/** An error whose message is safe and useful to show to the person or agent. */
export class FileError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Also the answer for a file someone may not see, so that asking does not tell
    them it exists. */
export const notFound = () => new FileError("That file no longer exists", 404);

/**
 * What to answer when something went wrong that nobody wrote words for: a mistake in HQ,
 * or something it works with that failed. That passes, or HQ has to be repaired, and
 * either way an editor keeps what was written and tries again.
 *
 * It used to be answered like a mistake in the request. Editors took that for a no, and
 * people read messages from inside the server.
 */
export function inPlainWords(err) {
  if (err?.statusCode || isDatabaseTrouble(err)) return err;
  // An address that means nothing.
  if (err instanceof URIError) return notFound();
  console.error("[files]", err);
  return new FileError(
    "Something went wrong in HQ. Try again in a moment.",
    500,
  );
}
