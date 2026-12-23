import { PAGE_FORMAT } from "@hq-shared/page/extensions.mjs";
import * as Y from "yjs";
import { onRealtime } from "../../../../platform/realtime";
import { fileApi } from "../../../api";
import { tabId } from "../../../screen/presence";
import type { SaveState } from "../../../screen/useOpenFile";
import { isRefusal } from "../../refusal";
import { fromBase64, toBase64 } from "./bytes";
import { type LocalCopy, openLocalCopy } from "./localCopy";
import { keepingWritten, knownBefore } from "./rescue";
import { unsentPages } from "../../../unsentPages";

/** Marks changes that came from HQ, so they are not sent back to it. */
const FROM_HQ = Symbol("from HQ");
/* Short enough that the others see words appear, long enough that fast typing is a
   few requests a second and not one for every key. */
const SEND_AFTER_MS = 80;
const LONGEST_WAIT_MS = 15_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface PageSync {
  doc: Y.Doc;
  /** Resolves when there is something to show, from this device or from HQ. */
  ready: Promise<void>;
  /** Resolves when HQ has everything, or cannot be reached. */
  flush: () => Promise<void>;
  close: () => void;
}

/**
 * Keeps one page the same here and in HQ.
 *
 * Everything typed is kept on this device at once and sent right after. Without a
 * connection people go on writing, and it is merged with what the others wrote when
 * the connection is back. That also works after closing HQ or restarting the
 * computer, see leftovers.ts.
 *
 * @param tell how saving goes
 * @param onLost HQ will not take what was written here, and the copy on this device goes
 *   too. This is the last chance to do something with it
 */
export function syncPage(
  fileId: string,
  {
    canWrite,
    tell,
    onLost = () => {},
  }: {
    canWrite: boolean;
    tell: (state: SaveState, problem?: string) => void;
    onLost?: (doc: Y.Doc, err: Error) => void;
  },
): PageSync {
  const doc = new Y.Doc();
  let copy: LocalCopy | null = null;
  let unsent: Uint8Array[] = [];
  /** On their way to HQ, which has not said yet that it has them. */
  let sending: Uint8Array[] = [];
  /** The number of the last change that arrived. A gap means that one is missing. */
  let seq = 0;
  let loaded = false;
  let closed = false;
  /** HQ will not take changes from this tab any more. */
  let refused = false;
  /** They wrote something, now or the last time, that HQ does not have. */
  let wrote = canWrite && unsentPages.has(fileId);
  /** What they wrote before the page went to the trash, say. It is on their screen, which
      used to say that it was saved. */
  let onlyHere = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let resync = false;

  let show = () => {};
  let fail = (_err: Error) => {};
  const ready = new Promise<void>((resolve, reject) => {
    show = resolve;
    fail = reject;
  });
  // Whoever waits for it hears of a failure. Nobody has to.
  ready.catch(() => {});

  const fromHq = (update: string) =>
    Y.applyUpdate(doc, fromBase64(update), FROM_HQ);

  /** Gets what is missing here and finds what HQ does not have yet. */
  const pull = async () => {
    const answer = await fileApi.sync(fileId, {
      clientId: tabId,
      known: toBase64(Y.encodeStateVector(doc)),
      format: PAGE_FORMAT,
    });
    const known = fromBase64(answer.known);
    const { update } = answer;
    if (update) {
      const has = Y.decodeStateVector(known);
      // The last words may have got there without this tab hearing of it. They used to
      // count as safe then, also when the paragraph was gone by the time they arrived.
      const had = knownBefore(has, unsent);
      keepingWritten(doc, had, () => fromHq(update), has);
    }
    // Someone wrote while the page was on its way here, and the news came first.
    if (!loaded && seq > answer.seq) resync = true;
    seq = answer.seq;
    loaded = true;
    const mine = Y.encodeStateAsUpdate(doc, known);
    // Two bytes say that there is nothing.
    const hasMore = mine.length > 2;
    unsent = canWrite && hasMore ? [mine] : [];
    onlyHere = !canWrite && hasMore;
    show();
  };

  const send = (updates: Uint8Array[], leaving = false) =>
    fileApi.sync(
      fileId,
      {
        clientId: tabId,
        update: toBase64(
          updates.length > 1 ? Y.mergeUpdates(updates) : updates[0],
        ),
        format: PAGE_FORMAT,
      },
      { leaving },
    );

  const push = async () => {
    sending = unsent;
    unsent = [];
    let isSettled = false;
    try {
      const answer = await send(sending);
      // Others did something before this got there, and the news of it is not here yet.
      // It may be that they deleted the paragraph these words are in.
      isSettled = answer.seq <= seq + 1;
      if (!isSettled) resync = true;
    } finally {
      if (!isSettled) unsent = [...sending, ...unsent];
      sending = [];
    }
  };

  /** Someone who may not see or change the page any more keeps no copy of it. */
  const forget = (err: Error) => {
    if (wrote) onLost(doc, err);
    unsentPages.remove(fileId);
    copy?.forget();
  };

  const work = async () => {
    try {
      while (!refused && (resync || !loaded || unsent.length > 0)) {
        if (resync || !loaded) {
          resync = false;
          await pull();
        } else {
          tell("saving");
          await push();
        }
        failures = 0;
      }
      if (refused) return;
      if (wrote) unsentPages.remove(fileId);
      wrote = false;
      if (onlyHere)
        tell("failed", "What you wrote last is only on this computer");
      else tell("saved");
    } catch (err) {
      if (isRefusal(err)) {
        refused = true;
        // In the trash it waits here for when the page is back.
        if (err.status === 403 || err.status === 404) forget(err);
        fail(err);
        tell("failed", err.message);
        return;
      }
      resync = true;
      failures += 1;
      if (unsent.length > 0 && !copy)
        tell("failed", `Not saved yet. ${(err as Error).message}`);
      else if (unsent.length > 0 || !loaded) tell("waiting");
      again(Math.min(LONGEST_WAIT_MS, 500 * 2 ** failures));
    }
  };

  /** One request at a time, so that changes from this tab arrive in order. */
  const run = () => {
    clearTimeout(timer);
    timer = undefined;
    running ??= work().finally(() => {
      running = null;
      if (!closed && !refused && !timer && (resync || unsent.length > 0))
        again();
    });
    return running;
  };
  const again = (ms = SEND_AFTER_MS) => {
    if (!closed) timer ??= setTimeout(() => void run(), ms);
  };
  /** Now, also when it was waiting to try again. */
  const now = () => {
    clearTimeout(timer);
    timer = undefined;
    resync = true;
    if (!refused) void run();
  };

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === FROM_HQ || origin === copy?.origin || !canWrite) return;
    if (!wrote) unsentPages.add(fileId);
    wrote = true;
    unsent.push(update);
    if (!refused && failures === 0) tell("saving");
    again();
  };
  doc.on("update", onUpdate);

  const stops = [
    onRealtime("connected", now),
    onRealtime("file_update", (data) => {
      if (data.fileId !== fileId) return;
      const next = Number(data.seq);
      if (loaded) {
        const takeIn = () => fromHq(String(data.update));
        const mine = [...sending, ...unsent];
        if (mine.length > 0) {
          const all = Y.decodeStateVector(Y.encodeStateVector(doc));
          keepingWritten(doc, knownBefore(all, mine), takeIn);
        } else takeIn();
        if (next > seq + 1) now();
      }
      seq = Math.max(seq, next);
    }),
  ];
  window.addEventListener("online", now);

  /* Closing the tab ends every request, also the one with the last words in it. This one
     goes on by itself. The browser allows that for some 60 KB, and more than that is
     sent the next time HQ is open here. */
  const leave = () => {
    const last = [...sending, ...unsent];
    if (last.length > 0 && !refused) void send(last, true).catch(() => {});
  };
  window.addEventListener("pagehide", leave);
  /** This tab is all there is, when the browser keeps no copy. */
  const warn = (e: BeforeUnloadEvent) => {
    if (!copy && !refused && sending.length + unsent.length > 0)
      e.preventDefault();
  };
  window.addEventListener("beforeunload", warn);

  const opened = openLocalCopy(fileId, doc).then((found) => {
    copy = found;
    if (closed) return;
    // Something to read right away, and all there is without a connection.
    if (found?.hasContent) show();
    void run();
  });

  const finish = async () => {
    await opened;
    if (unsent.length > 0 && !refused) await run();
    while (unsent.length > 0 && !refused && !copy) {
      await wait(LONGEST_WAIT_MS);
      await run();
    }
  };

  return {
    doc,
    ready,
    async flush() {
      await opened;
      if ((!loaded || unsent.length > 0) && !refused) await run();
    },
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      for (const stop of stops) stop();
      window.removeEventListener("online", now);
      doc.off("update", onUpdate);
      void finish().finally(() => {
        window.removeEventListener("pagehide", leave);
        window.removeEventListener("beforeunload", warn);
        copy?.close();
        doc.destroy();
      });
    },
  };
}
