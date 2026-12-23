/**
 * Runs `work` again whenever something may have changed, one at a time. Asked for
 * while it runs, it runs once more afterwards, so what it leaves is never older
 * than the last time it was asked for. Asked for several times at the same moment,
 * as by an editor and the panel beside it, it runs once.
 */
export function latest(work: () => Promise<void>) {
  let running: Promise<void> | null = null;
  let again = false;
  const run = async () => {
    do {
      await Promise.resolve();
      again = false;
      await work();
    } while (again);
  };
  return () => {
    if (running) again = true;
    else
      running = run().finally(() => {
        running = null;
      });
    return running;
  };
}
