import type { NewRow } from "../api";
import {
  type Change,
  type DatabaseProps,
  undoOf,
  withoutOthers,
} from "../model";
import { draftRows, type HowToAdd } from "./drafts";
import { propsWith } from "./pending";
import { sendChanges, sendCopies, sendRows, sendTrash } from "./send";
import { type Database, databaseNow } from "./snapshot";
import type { Step } from "./undo";

/* What someone does in a database, as steps that can be taken back and done again.
   Either way leaves alone what someone else changed since: a cell, a name or the width
   of a column that another person has set goes on being what they made of it. */

/** Several steps as one, taken back in reverse. */
export const together = (steps: Step[]): Step => {
  const all = (work: ReturnType<Step["redo"]>[]) => {
    const going = work.filter((w) => w !== null);
    return going.length
      ? Promise.all(going).then((done) => done.some(Boolean))
      : null;
  };
  return {
    redo: () => all(steps.map((s) => s.redo())),
    undo: () => all(steps.toReversed().map((s) => s.undo())),
  };
};

/** Changes to columns and views. */
export function settingsStep({ file, props }: Database, changes: Change[]) {
  const back: Change[][] = [];
  let next = props;
  for (const change of changes) {
    // Each is worked out from what is there before it.
    back.unshift(undoOf(next, change));
    next = propsWith(next, [change]);
  }
  let left: DatabaseProps = props;
  const send = (list: Change[]) => {
    const now = databaseNow(file.id)?.props;
    const ready = now ? withoutOthers(list, left, now) : [];
    if (!now || ready.length === 0) return null;
    left = propsWith(now, ready);
    return sendChanges(file.id, ready);
  };
  return {
    redo: () => send(changes),
    undo: () => send(back.flat()),
  } satisfies Step;
}

/** New rows. Taken back they are in the trash, with what was written in them since. */
export function rowsStep(
  database: Database,
  rows: NewRow[],
  how: HowToAdd,
): Step & { ids: string[] } {
  const { id } = database.file;
  const made = draftRows(database, rows, how);
  const ids = made.map((r) => r.id);
  let isDone = false;
  return {
    ids,
    redo: () => {
      if (isDone) return sendTrash(id, ids, true);
      isDone = true;
      return sendRows(id, made, rows, how);
    },
    undo: () => sendTrash(id, ids, false),
  };
}

export function copyStep(databaseId: string, ids: string[]): Step {
  /** The copies, as soon as the server has made them. */
  let made: Promise<string[]> | null = null;
  return {
    redo: async () => {
      if (made) return sendTrash(databaseId, await made, true);
      made = sendCopies(databaseId, ids);
      return (await made).length > 0;
    },
    undo: async () => sendTrash(databaseId, (await made) ?? [], false),
  };
}

export const trashStep = (databaseId: string, ids: string[]): Step => ({
  redo: () => sendTrash(databaseId, ids, false),
  undo: () => sendTrash(databaseId, ids, true),
});
