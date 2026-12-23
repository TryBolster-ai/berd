import { PAGE_FORMAT } from "@hq-shared/page/extensions.mjs";
import * as Y from "yjs";
import { HqServerError } from "../../../../platform/bridge";
import { onRealtime } from "../../../../platform/realtime";
import { fileApi } from "../../../api";
import { tabId } from "../../../screen/presence";
import type { SaveState } from "../../../screen/useOpenFile";
import { fromBase64, toBase64 } from "./bytes";
import { type LocalCopy, openLocalCopy } from "./localCopy";

/** Marks changes that came from HQ, so they are not sent back to it. */
const FROM_HQ = Symbol("from HQ");
/* Short enough that the others see words appear, long enough that fast typing is a
   few requests a second and not one for every key. */
const SEND_AFTER_MS = 80;
const LONGEST_WAIT_MS = 15_000;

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
 * computer.
 *
 * @param tell how saving goes
 */
export function syncPage(
  fileId: string,
  {
    canWrite,
    tell,
  }: {
    canWrite: boolean;
    tell: (state: SaveState, problem?: string) => void;
  },
): PageSync {
  const doc = new Y.Doc();
  let copy: LocalCopy | null = null;
  let unsent: Uint8Array[] = [];
  /** The number of the last change that arrived. A gap means that one is missing. */
  let seq = 0;
  let loaded = false;
  let closed = false;
  /** HQ will not take changes from this tab any more. */
  let refused = false;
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
    if (answer.update) fromHq(answer.update);
    seq = answer.seq;
    loaded = true;
    const mine = Y.encodeStateAsUpdate(doc, fromBase64(answer.known));
    // Two bytes say that there is nothing.
    unsent = canWrite && mine.length > 2 ? [mine] : [];
    show();
  };

  const push = async () => {
    const batch = unsent;
    unsent = [];
    try {
      await fileApi.sync(fileId, {
        clientId: tabId,
        update: toBase64(batch.length > 1 ? Y.mergeUpdates(batch) : batch[0]),
        format: PAGE_FORMAT,
      });
    } catch (err) {
      unsent = [...batch, ...unsent];
      throw err;
    }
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
      tell("saved");
    } catch (err) {
      const status = err instanceof HqServerError ? err.status : 0;
      // The server understood and said no, so asking again gives the same answer.
      if (status >= 400 && status < 500 && status !== 429) {
        refused = true;
        if (status === 403 || status === 404) copy?.forget();
        fail(err as Error);
        tell("failed", (err as Error).message);
        return;
      }
      resync = true;
      failures += 1;
      if (unsent.length > 0 || !loaded) tell("waiting");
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
    unsent.push(update);
    if (!refused && failures === 0) tell("saving");
    again();
  };
  doc.on("update", onUpdate);

  const stops = [
    onRealtime("connected", now),
    onRealtime("file_update", (data) => {
      if (data.fileId !== fileId || !loaded) return;
      const next = Number(data.seq);
      if (data.clientId !== tabId) fromHq(String(data.update));
      if (next > seq + 1) now();
      seq = Math.max(seq, next);
    }),
  ];
  window.addEventListener("online", now);

  void openLocalCopy(fileId, doc).then((opened) => {
    copy = opened;
    if (closed) return opened?.close();
    // Something to read right away, and all there is without a connection.
    if (opened?.hasContent) show();
    void run();
  });

  return {
    doc,
    ready,
    async flush() {
      if (unsent.length > 0 && !refused) await run();
    },
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      for (const stop of stops) stop();
      window.removeEventListener("online", now);
      doc.off("update", onUpdate);
      const last = unsent.length > 0 && !refused ? run() : Promise.resolve();
      void last.finally(() => {
        copy?.close();
        doc.destroy();
      });
    },
  };
}
