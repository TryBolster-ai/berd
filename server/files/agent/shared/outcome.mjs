/* What became of the steps an agent chose, after an open editor carried them out. Used by
   the browser, to know whether the agent has to see the file again, and by the server. */

/** A cell with a mistake in it, as the spreadsheet editor says it: "B4 shows #REF!". */
const SHOWS_MISTAKE = /\bshows? #[A-Z]/;

/**
 * Whether the agent should have another look: nothing was done, or a formula came to a
 * mistake. Words that were not found are no reason. The rest of the steps counts, and the
 * person reads which one did not.
 *
 * @param result what the editor said, one line for each step
 */
export const cameOutWrong = ({ result, failed }) =>
  Boolean(failed) || SHOWS_MISTAKE.test(result);
