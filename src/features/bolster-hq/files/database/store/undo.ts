/* What Command+Z takes back in a database, one thing someone did at a time. Kept for
   this visit. */

/** Something someone did, see steps.ts. Each way gives null when there is nothing to do
    any more, because others changed all of it since. */
export interface Step {
  redo: () => Promise<boolean> | null;
  undo: () => Promise<boolean> | null;
}

const MOST = 100;
const done = new Map<string, Step[]>();
const undone = new Map<string, Step[]>();

function forget(databaseId: string, step: Step) {
  for (const list of [done, undone])
    list.set(
      databaseId,
      (list.get(databaseId) ?? []).filter((s) => s !== step),
    );
}

/** Does a step, which can then be taken back. One that the server refused cannot. */
export async function perform(databaseId: string, step: Step) {
  done.set(databaseId, [...(done.get(databaseId) ?? []), step].slice(-MOST));
  undone.delete(databaseId);
  const isDone = await step.redo();
  if (!isDone) forget(databaseId, step);
  return Boolean(isDone);
}

/** Takes back this very step, whatever was done after it. */
export function takeBack(databaseId: string, step: Step) {
  forget(databaseId, step);
  return step.undo();
}

async function move(
  databaseId: string,
  from: Map<string, Step[]>,
  to: Map<string, Step[]>,
  way: keyof Step,
) {
  for (;;) {
    const list = from.get(databaseId) ?? [];
    const step = list.at(-1);
    if (!step) return false;
    from.set(databaseId, list.slice(0, -1));
    const work = step[way]();
    // Pressing the keys always does something, as long as there is something to do.
    if (!work) continue;
    to.set(databaseId, [...(to.get(databaseId) ?? []), step]);
    await work;
    return true;
  }
}

/** False when there is nothing left to take back. */
export const undo = (databaseId: string) =>
  move(databaseId, done, undone, "undo");
export const redo = (databaseId: string) =>
  move(databaseId, undone, done, "redo");
