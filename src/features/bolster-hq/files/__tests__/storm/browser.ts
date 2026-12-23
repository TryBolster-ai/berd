import { vi } from "vitest";
import * as Y from "yjs";
import type { Wire } from "./wire";

const AGAIN_MS = 60;

/** What a computer keeps of the pages that were open on it, after a crash too. */
export type Disk = Map<string, Uint8Array[]>;

export type Browser = Awaited<ReturnType<typeof openBrowser>>;

/** Stands in for IndexedDB, which the test has none of. */
const copyOn = (disk: Disk) => ({
  async openLocalCopy(fileId: string, doc: Y.Doc) {
    const kept = disk.get(fileId) ?? [];
    disk.set(fileId, kept);
    const origin = { disk };
    for (const update of kept) Y.applyUpdate(doc, update, origin);
    const keep = (update: Uint8Array, from: unknown) => {
      if (from !== origin) kept.push(update);
    };
    doc.on("update", keep);
    return {
      origin,
      hasContent: doc.getXmlFragment("default").length > 0,
      close: () => doc.off("update", keep),
      forget: () => disk.delete(fileId),
    };
  },
});

/** Reads the live events the way a browser does, which begins again when they end. */
function listen(url: string, hear: (event: string, data: string) => void) {
  const stop = new AbortController();
  void (async () => {
    while (!stop.signal.aborted) {
      try {
        const res = await fetch(`${url}/api/v1/events`, {
          signal: stop.signal,
        });
        let rest = "";
        const text = new TextDecoder();
        for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
          rest += text.decode(part, { stream: true });
          const said = rest.split("\n\n");
          rest = said.pop() ?? "";
          for (const one of said) {
            const [event, data] = one.split("\ndata: ");
            if (data) hear(event.replace("event: ", ""), data);
          }
        }
      } catch {
        // Cut off.
      }
      await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
    }
  })();
  return () => stop.abort();
}

let last: Promise<unknown> = Promise.resolve();

/** One tab of HQ with everything that keeps files in it, apart from the screen. Each
    has its own copy of HQ's modules, because those hold what one tab knows. They are
    loaded for one tab after the other, or two would get some of each other's. */
export function openBrowser(...tab: Parameters<typeof load>) {
  const opened = last.then(() => load(...tab));
  last = opened;
  return opened;
}

async function load(person: string, wire: Wire, disk: Disk) {
  vi.resetModules();
  vi.doMock("../../editors/page/sync/localCopy", () => copyOn(disk));
  const { useBolsterHqStore } = await import(
    "../../../store/useBolsterHqStore"
  );
  useBolsterHqStore.setState({
    controlPlaneUrl: wire.url,
    currentUserId: person,
  });
  const { emitRealtime, REALTIME_EVENTS } = await import(
    "../../../platform/realtime"
  );
  const { syncPage } = await import("../../editors/page/sync/pageSync");
  const { OwnUndo } = await import("../../editors/page/sync/ownUndo");
  const { connectFiles, useFiles } = await import("../../useFiles");
  const { databaseActions } = await import("../../database/store/actions");
  const { databaseNow } = await import("../../database/store/snapshot");
  const { usePending } = await import("../../database/store/pending");
  const { fileApi } = await import("../../api");

  const known = new Set<string>(REALTIME_EVENTS);
  const stops = [
    listen(wire.url, (event, data) => {
      if (known.has(event))
        emitRealtime(event as (typeof REALTIME_EVENTS)[number], data);
    }),
    connectFiles(),
  ];
  return {
    person,
    wire,
    fileApi,
    syncPage,
    OwnUndo,
    databaseActions,
    databaseNow,
    useFiles,
    /** What it shows but HQ has not taken yet. */
    unsaved: () => usePending.getState().steps,
    close() {
      for (const stop of stops) stop();
    },
  };
}
