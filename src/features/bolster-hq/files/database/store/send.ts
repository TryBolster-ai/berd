import { HqServerError } from "../../../platform/bridge";
import { onRealtime } from "../../../platform/realtime";
import { tellProblem } from "../../drive/tell";
import { createPauses } from "../../editors/refusal";
import type { HqFile } from "../../types";
import { fileActions, useFiles } from "../../useFiles";
import {
  databaseApi,
  type LeftOut,
  type Moment,
  type NewRow,
  type RowEdit,
} from "../api";
import type { Change } from "../model";
import { today } from "./clock";
import { gotId, isNew, realId, whenRealValues } from "./ids";
import { addPending, type Pending, usePending } from "./pending";
import { inOrder } from "./queue";

/* Sends what people do with a database to the server. Everything shows at once and
   goes after what came before it. When the server refuses, the screen goes back and
   says why. When it cannot be reached, what was done stays on screen and is sent again
   until it arrives, so a cell that is typed in a train is not lost in a tunnel. */

/* The server takes this many at once. Longer lists go in pieces. */
const CHANGES_AT_ONCE = 200;
const ROWS_AT_ONCE = 1_000;
const COPIES_AT_ONCE = 200;

const pieces = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

/** What stands in for HQ answers with these while a new version of it starts, or when
    it has too much to do. Anything else is an answer, also when HQ itself has an error:
    asking the same again would hold up everything that comes after it. */
const LATER = [408, 429, 502, 503, 504];
const isAnswer = (err: unknown) =>
  err instanceof HqServerError && !LATER.includes(err.status);

/** Resolves when the connection is back, or after a while. */
const nextTry = (ms: number) =>
  new Promise<void>((resolve) => {
    const go = () => {
      clearTimeout(timer);
      window.removeEventListener("online", go);
      stop();
      resolve();
    };
    const timer = setTimeout(go, ms);
    window.addEventListener("online", go);
    const stop = onRealtime("connected", go);
  });

async function untilAnswered<T>(ask: () => Promise<T>): Promise<T> {
  const pauses = createPauses();
  for (;;)
    try {
      const answer = await ask();
      usePending.setState({ cutOff: false });
      return answer;
    } catch (err) {
      const cutOff = !isAnswer(err);
      usePending.setState({ cutOff });
      if (!cutOff) throw err;
      await nextTry(pauses.next());
    }
}

/**
 * Shows `shown` until the server has done all of it.
 *
 * @param parts one request after the other
 * @param after called with each answer, before anything else is sent
 * @returns false when the server refused
 */
async function run<T>(
  shown: Omit<Pending, "key">,
  parts: (() => Promise<T>)[],
  after: (answer: T, part: number) => unknown,
): Promise<boolean> {
  const drop = addPending(shown);
  try {
    await inOrder(shown.databaseId, async () => {
      for (const [i, part] of parts.entries())
        await after(await untilAnswered(part), i);
    });
    return true;
  } catch (err) {
    tellProblem(err);
    return false;
  } finally {
    drop();
  }
}

const refresh = () => useFiles.getState().refresh();

export const sendChanges = (databaseId: string, changes: Change[]) =>
  run(
    { databaseId, changes },
    pieces(changes, CHANGES_AT_ONCE).map(
      (some) => () => databaseApi.change(databaseId, some),
    ),
    (files) => fileActions.put(...files),
  );

/** Another type for a column, after which every row may be different. */
export const sendConversion = (
  databaseId: string,
  change: Change,
  onDone: (leftOut: LeftOut) => void,
) =>
  run(
    { databaseId, changes: [change] },
    [() => databaseApi.convert(databaseId, change)],
    ({ leftOut }) => {
      onDone(leftOut);
      return refresh();
    },
  );

const ready = <E extends NewRow>(edits: E[]): Promise<E[]> =>
  Promise.all(
    edits.map(async (edit) => ({
      ...edit,
      ...(edit.values && { values: await whenRealValues(edit.values) }),
    })),
  );

export const sendEdits = (databaseId: string, edits: RowEdit[]) =>
  run(
    { databaseId, edits },
    pieces(edits, ROWS_AT_ONCE).map(
      (some) => async () =>
        databaseApi.changeRows(
          databaseId,
          (await ready(some)).map((e) => ({ ...e, id: realId(e.id) })),
        ),
    ),
    (files) => fileActions.put(...files),
  );

/** @param made how the rows look until the server has made them, see drafts.ts */
export async function sendRows(
  databaseId: string,
  made: HqFile[],
  rows: NewRow[],
  how: { template?: string | null; asTemplate?: boolean },
) {
  const isDone = await run(
    { databaseId, made },
    pieces(rows, ROWS_AT_ONCE).map((some) => {
      const key = crypto.randomUUID();
      return async () =>
        databaseApi.addRows(databaseId, {
          rows: await ready(some),
          ...how,
          today: today(),
          key,
        });
    }),
    // The server answers in the order of the rows.
    (files, part) => {
      for (const [i, file] of files.entries())
        gotId(made[part * ROWS_AT_ONCE + i].id, file.id);
      fileActions.put(...files);
    },
  );
  // Nothing goes on waiting for a row that never comes.
  for (const row of made) if (isNew(row.id)) gotId(row.id, null);
  return isDone;
}

export async function sendCopies(databaseId: string, ids: string[]) {
  const made: string[] = [];
  await run(
    { databaseId },
    pieces(ids, COPIES_AT_ONCE).map((some) => {
      const key = crypto.randomUUID();
      return () => databaseApi.duplicate(databaseId, some.map(realId), key);
    }),
    (files) => {
      made.push(...files.map((f) => f.id));
      fileActions.put(...files);
    },
  );
  return made;
}

/** What all of a database would be like, once everything that was done here has arrived. */
export const askBefore = (databaseId: string, eventId: string) =>
  inOrder(databaseId, () => databaseApi.lookBack(databaseId, eventId));

/** Puts all of a database back.
    @returns the way back again, or null when the server refused */
export async function sendPutBack(databaseId: string, to: Moment) {
  const key = crypto.randomUUID();
  let next: Moment | null = null;
  await run(
    { databaseId },
    [() => databaseApi.putBack(databaseId, { ...to, key })],
    (moment) => {
      next = moment;
      return refresh();
    },
  );
  return next as Moment | null;
}

/** Into the trash, or back out of it. */
export const sendTrash = (databaseId: string, ids: string[], back: boolean) =>
  run(
    { databaseId, ...(back ? {} : { gone: ids }) },
    pieces(ids, ROWS_AT_ONCE).map(
      (some) => () => databaseApi.trash(databaseId, some.map(realId), back),
    ),
    refresh,
  );
