/* For tests on a computer that is busy with something else, such as the ones that CI gets.
   A test that measured with a clock there failed now and then, and held up a release that
   had nothing wrong with it. */

/** How many milliseconds this thread, which is all of the server's, has worked. The clock
    also counts what other programs do meanwhile, and this does not. */
export function worked() {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1_000;
}

/** Waits for what comes by itself after an answer, for as long as it takes.
    @returns what `look` finds */
export async function until(look, longestMs = 60_000) {
  const end = Date.now() + longestMs;
  for (;;) {
    const found = await look();
    if (found) return found;
    if (Date.now() > end) throw new Error(`Not there: ${look}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
