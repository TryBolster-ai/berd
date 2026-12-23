import { tellBusy } from "./tell";

/** The browser refuses requests when thousands wait at once, and the first to be
    answered would wait for all of them. */
const AT_ONCE = 100;

/**
 * Does something for each of many files, a part at a time. What fails does not stop
 * the others.
 *
 * @param doing what to say while it takes a while, such as "Moving files". Whoever
 *   sees that can stop it, and what is done by then stays done
 * @returns how it went for each, in order. Shorter when it was stopped
 */
export async function inBatches<T, R>(
  list: readonly T[],
  doing: string,
  work: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = [];
  let stopped = false;
  const busy =
    list.length > AT_ONCE
      ? tellBusy(doing, () => {
          stopped = true;
        })
      : null;
  while (results.length < list.length && !stopped) {
    const next = list.slice(results.length, results.length + AT_ONCE);
    results.push(...(await Promise.allSettled(next.map(work))));
    busy?.say(`${doing}: ${results.length} of ${list.length}`);
  }
  busy?.end();
  return results;
}
