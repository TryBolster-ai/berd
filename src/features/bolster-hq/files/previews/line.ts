/** Thrown for work that nobody waits for any more. */
export const dropped = () => new DOMException("Stopped", "AbortError");

/**
 * Does no more than `atOnce` things at the same moment, in the order they were asked
 * for. What is dropped while it waits is never started: someone who scrolls through two
 * thousand files wants to see the ones they stop at, and not wait for all the others.
 */
export function createLine(atOnce: number) {
  let running = 0;
  const waiting = new Set<() => void>();

  const turn = (signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const go = () => {
        waiting.delete(go);
        signal?.removeEventListener("abort", leave);
        running += 1;
        resolve();
      };
      const leave = () => {
        waiting.delete(go);
        reject(dropped());
      };
      if (signal?.aborted) return reject(dropped());
      if (running < atOnce) return go();
      waiting.add(go);
      signal?.addEventListener("abort", leave, { once: true });
    });

  return async <T>(work: () => Promise<T>, signal?: AbortSignal) => {
    await turn(signal);
    try {
      return await work();
    } finally {
      running -= 1;
      const [next] = waiting;
      next?.();
    }
  };
}
