const KEEP_MS = 10 * 60_000;

/**
 * Does each thing once, however often it is asked for.
 *
 * When a connection breaks, a browser cannot know whether what it sent arrived, so it
 * sends it again. A cell can be set twice, but a row would be there twice.
 *
 * @returns `once(key, work)`. The same key gets the same answer for ten minutes,
 *   unless it failed. Without a key it just does the work
 */
export function createOnce(keepMs = KEEP_MS) {
  const done = new Map();
  return (key, work) => {
    if (!key) return work();
    if (!done.has(key)) {
      const answer = work();
      done.set(key, answer);
      answer.then(
        () => setTimeout(() => done.delete(key), keepMs).unref(),
        () => done.delete(key),
      );
    }
    return done.get(key);
  };
}
