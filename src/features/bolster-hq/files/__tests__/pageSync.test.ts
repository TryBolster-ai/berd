import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { HqServerError } from "../../platform/bridge";
import { emitRealtime } from "../../platform/realtime";
import { fileApi } from "../api";
import { fromBase64, toBase64 } from "../editors/page/sync/bytes";
import { type PageSync, syncPage } from "../editors/page/sync/pageSync";

/* A page in HQ, as the server keeps it, with a connection that can be cut. */
function makeHq() {
  const doc = new Y.Doc();
  const hq = {
    doc,
    seq: 0,
    refuse: null as Error | null,
    requests: 0,
    text: () => doc.getText("t").toString(),
    /** Someone else types. `heard` is false when the news of it gets lost. */
    type(words: string, heard = true) {
      const before = Y.encodeStateVector(doc);
      doc.getText("t").insert(doc.getText("t").length, words);
      hq.seq++;
      if (heard)
        emitRealtime(
          "file_update",
          JSON.stringify({
            fileId: "p",
            clientId: "another tab",
            seq: hq.seq,
            update: toBase64(Y.encodeStateAsUpdate(doc, before)),
          }),
        );
    },
  };
  vi.spyOn(fileApi, "sync").mockImplementation(async (_id, body) => {
    hq.requests++;
    if (hq.refuse) throw hq.refuse;
    const { known, update } = body as { known?: string; update?: string };
    if (update) {
      Y.applyUpdate(doc, fromBase64(update));
      hq.seq++;
    }
    return {
      seq: hq.seq,
      known: toBase64(Y.encodeStateVector(doc)),
      update: known
        ? toBase64(Y.encodeStateAsUpdate(doc, fromBase64(known)))
        : null,
    } as Awaited<ReturnType<typeof fileApi.sync>>;
  });
  return hq;
}

const open = (tell: (state: string, problem?: string) => void = () => {}) =>
  syncPage("p", { canWrite: true, tell });
const textOf = (page: PageSync) => page.doc.getText("t").toString();
const type = (page: PageSync, words: string) =>
  page.doc.getText("t").insert(0, words);

describe("a page that is open", () => {
  let hq: ReturnType<typeof makeHq>;
  beforeEach(() => {
    vi.useFakeTimers();
    hq = makeHq();
    return () => vi.useRealTimers();
  });

  it("starts with what HQ has and sends what is typed", async () => {
    hq.type("world", false);
    const page = open();
    await page.ready;
    expect(textOf(page)).toBe("world");
    type(page, "Hello ");
    await vi.advanceTimersByTimeAsync(200);
    expect(hq.text()).toBe("Hello world");
    page.close();
  });

  it("sends fast typing together", async () => {
    const page = open();
    await page.ready;
    const before = hq.requests;
    for (const key of "typing") type(page, key);
    await vi.advanceTimersByTimeAsync(200);
    expect(hq.requests - before).toBe(1);
    expect(hq.text()).toBe("gnipyt");
    page.close();
  });

  it("shows what others type and does not send it back", async () => {
    const page = open();
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    const before = hq.requests;
    hq.type("Hi");
    expect(textOf(page)).toBe("Hi");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(hq.requests).toBe(before);
    page.close();
  });

  it("asks again when it missed something", async () => {
    const page = open();
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    hq.type("one ", false);
    hq.type("two");
    await vi.advanceTimersByTimeAsync(200);
    expect(textOf(page)).toBe("one two");
    page.close();
  });

  it("keeps what is typed without a connection and merges it later", async () => {
    const states: string[] = [];
    const page = open((state) => states.push(state));
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    hq.refuse = new TypeError("Failed to fetch");
    type(page, "mine ");
    await vi.advanceTimersByTimeAsync(300);
    expect(states.at(-1)).toBe("waiting");
    hq.type("theirs", false);
    hq.refuse = null;
    emitRealtime("connected", "{}");
    await vi.advanceTimersByTimeAsync(300);
    expect(hq.text()).toBe(textOf(page));
    expect(hq.text()).toContain("mine ");
    expect(hq.text()).toContain("theirs");
    expect(states.at(-1)).toBe("saved");
    page.close();
  });

  it("tries again by itself, less and less often", async () => {
    const page = open();
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    hq.refuse = new HqServerError("Down", 503);
    type(page, "x");
    const before = hq.requests;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hq.requests - before).toBeGreaterThan(3);
    expect(hq.requests - before).toBeLessThan(12);
    hq.refuse = null;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(hq.text()).toBe("x");
    page.close();
  });

  it("stops when HQ says no, and says why", async () => {
    const states: [string, string?][] = [];
    const page = open((...state) => states.push(state));
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    hq.refuse = new HqServerError("You can only read this", 403);
    type(page, "x");
    await vi.advanceTimersByTimeAsync(200);
    expect(states.at(-1)).toEqual(["failed", "You can only read this"]);
    const before = hq.requests;
    type(page, "y");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hq.requests).toBe(before);
    page.close();
  });

  it("sends the last words when it is closed right after typing", async () => {
    const page = open();
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    type(page, "last");
    page.close();
    await vi.advanceTimersByTimeAsync(200);
    expect(hq.text()).toBe("last");
  });
});
