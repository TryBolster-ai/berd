import { partialReply } from "./answer.mjs";

const TELL_EVERY_MS = 250;

/**
 * Tells the person how far the agent is while it writes: the reply as far as it goes,
 * and then that it is writing the changes, which can take much longer.
 *
 * @param tell gets `{ writing, doing }`
 * @returns a function for every piece the model writes
 */
export function createProgress(tell) {
  let written = "";
  let told = 0;
  return (part) => {
    written += part;
    if (Date.now() - told < TELL_EVERY_MS) return;
    told = Date.now();
    const writing = partialReply(written);
    if (writing)
      tell({
        writing,
        doing: written.includes("</reply>") ? "Writing the changes" : null,
      });
  };
}
