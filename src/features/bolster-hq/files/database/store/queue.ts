/* One request at a time for each database. Changes reach the server in the order they
   were made, and a row that was just added exists before someone's words for it
   arrive. */

const queues = new Map<string, Promise<unknown>>();

export function inOrder<T>(databaseId: string, work: () => Promise<T>) {
  const before = queues.get(databaseId) ?? Promise.resolve();
  const run = before.then(work, work);
  const settled = run.catch(() => {});
  queues.set(databaseId, settled);
  void settled.then(() => {
    if (queues.get(databaseId) === settled) queues.delete(databaseId);
  });
  return run;
}

/** Resolves when nothing is on its way any more. */
export const settled = (databaseId: string) =>
  (queues.get(databaseId) ?? Promise.resolve()).then(() => {});
