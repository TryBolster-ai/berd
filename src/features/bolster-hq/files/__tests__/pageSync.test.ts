import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { HqServerError } from "../../platform/bridge";
import { emitRealtime } from "../../platform/realtime";
import { fileApi } from "../api";
import { fromBase64, toBase64 } from "../editors/page/sync/bytes";
import { sendLeftovers } from "../editors/page/sync/leftovers";
import { type PageSync, syncPage } from "../editors/page/sync/pageSync";
import { unsentPages } from "../unsentPages";

/* What the browser keeps on this device. `works` is false in a private window. */
const device = vi.hoisted(() => ({
  works: true,
  pages: new Map<string, Uint8Array[]>(),
}));
vi.mock("../editors/page/sync/localCopy", () => ({
  async openLocalCopy(fileId: string, doc: Y.Doc) {
    if (!device.works) return null;
    const kept = device.pages.get(fileId) ?? [];
    device.pages.set(fileId, kept);
    const origin = {};
    for (const update of kept) Y.applyUpdate(doc, update, origin);
    const keep = (update: Uint8Array) => kept.push(update);
    doc.on("update", keep);
    return {
      origin,
      hasContent: kept.length > 0,
      close: () => doc.off("update", keep),
      forget: () => device.pages.delete(fileId),
    };
  },
}));

/* A page in HQ, as the server keeps it, with a connection that can be cut. */
function makeHq() {
  const doc = new Y.Doc();
  const hq = {
    doc,
    seq: 0,
    refuse: null as Error | null,
    requests: 0,
    /** Answers wait for this. */
    slow: null as Promise<unknown> | null,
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
    await hq.slow;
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
    device.works = true;
    device.pages.clear();
    localStorage.clear();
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

  it("gets what others write while the page is on its way", async () => {
    let answer = () => {};
    hq.slow = new Promise<void>((resolve) => {
      answer = resolve;
    });
    vi.mocked(fileApi.sync).mockImplementationOnce(async () => {
      const early = {
        seq: hq.seq,
        known: toBase64(Y.encodeStateVector(hq.doc)),
        update: toBase64(Y.encodeStateAsUpdate(hq.doc)),
      };
      await hq.slow;
      return early;
    });
    const page = open();
    await vi.advanceTimersByTimeAsync(10);
    hq.type("theirs");
    answer();
    await vi.advanceTimersByTimeAsync(200);
    expect(textOf(page)).toBe("theirs");
    page.close();
  });

  describe("when a colleague moves the paragraph they are in", () => {
    const pageIn = (doc: Y.Doc) => doc.getXmlFragment("default");
    const wordsOf = (doc: Y.Doc) =>
      pageIn(doc)
        .toString()
        .replace(/<paragraph[^>]*>/g, "")
        .replaceAll("</paragraph>", "|");
    const block = (id: string, words: string) => {
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.setAttribute("blockId", id);
      paragraph.insert(0, [new Y.XmlText(words)]);
      return paragraph;
    };
    /** To the top, as it is in HQ by then. The news of it is to be told later. */
    const move = () => {
      const page = pageIn(hq.doc);
      const words = page
        .get(1)
        .toString()
        .replace(/<[^>]*>/g, "");
      const before = Y.encodeStateVector(hq.doc);
      page.delete(1, 1);
      page.insert(0, [block("b", words)]);
      hq.seq++;
      const { seq } = hq;
      const update = toBase64(Y.encodeStateAsUpdate(hq.doc, before));
      return () =>
        emitRealtime(
          "file_update",
          JSON.stringify({ fileId: "p", clientId: "x", seq, update }),
        );
    };
    /** What HQ does with the words, in place of taking them in and saying so. */
    const words = async (arrive: (take: () => { seq: number }) => unknown) => {
      pageIn(hq.doc).insert(0, [block("a", "one"), block("b", "two")]);
      const page = open();
      await page.ready;
      await vi.advanceTimersByTimeAsync(200);
      vi.mocked(fileApi.sync).mockImplementationOnce(async (_id, body) => {
        const take = () => {
          Y.applyUpdate(hq.doc, fromBase64(body.update ?? ""));
          hq.seq++;
          return { seq: hq.seq, known: "", update: null };
        };
        return arrive(take) as Awaited<ReturnType<typeof fileApi.sync>>;
      });
      const text = (pageIn(page.doc).get(1) as Y.XmlElement).get(0);
      (text as Y.XmlText).insert(3, " more");
      await vi.advanceTimersByTimeAsync(5_000);
      expect(wordsOf(page.doc)).toBe(wordsOf(hq.doc));
      page.close();
      return wordsOf(hq.doc);
    };
    const cutOff = () => {
      throw new TypeError("Failed to fetch");
    };

    it("takes them along when HQ got them too late, and could not say so", async () => {
      const page = await words((take) => {
        move();
        take();
        cutOff();
      });
      expect(page).toBe("two more|one|");
    });

    it("takes them along when HQ says so before the news of it is here", async () => {
      const page = await words((take) => {
        const tell = move();
        setTimeout(tell, 20);
        return take();
      });
      expect(page).toBe("two more|one|");
    });

    it("has them once when they were there in time", async () => {
      const page = await words((take) => {
        take();
        move();
        cutOff();
      });
      expect(page).toBe("two more|one|");
    });
  });

  it("sends the last words when the tab is closed", async () => {
    const page = open();
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    // One request is on its way, and the browser ends it.
    vi.mocked(fileApi.sync).mockReturnValueOnce(new Promise(() => {}));
    type(page, "words");
    await vi.advanceTimersByTimeAsync(100);
    type(page, "last ");
    window.dispatchEvent(new Event("pagehide"));
    expect(vi.mocked(fileApi.sync).mock.lastCall?.[2]).toEqual({
      leaving: true,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(hq.text()).toBe("last words");
  });

  it("sends what was written without a connection when the page is closed", async () => {
    hq.refuse = new TypeError("Failed to fetch");
    const page = open();
    type(page, "on a train");
    await vi.advanceTimersByTimeAsync(1_000);
    page.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(unsentPages.list()).toEqual(["p"]);

    hq.refuse = null;
    await sendLeftovers();
    expect(hq.text()).toBe("on a train");
    expect(unsentPages.list()).toEqual([]);
  });

  it("does not say saved for words that are only on this device", async () => {
    hq.refuse = new HqServerError("That file is in the trash", 409);
    const page = open();
    type(page, "too late");
    await vi.advanceTimersByTimeAsync(200);
    page.close();
    await vi.advanceTimersByTimeAsync(200);

    // In the trash it can still be read.
    hq.refuse = null;
    const states: [string, string?][] = [];
    const again = syncPage("p", {
      canWrite: false,
      tell: (...state) => states.push(state),
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(textOf(again)).toBe("too late");
    expect(states.at(-1)?.[0]).toBe("failed");
    expect(hq.text()).toBe("");
    again.close();
  });

  it("goes on trying when the browser keeps nothing", async () => {
    device.works = false;
    const states: [string, string?][] = [];
    const page = open((...state) => states.push(state));
    await page.ready;
    hq.refuse = new HqServerError("Down", 503);
    type(page, "only here");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(states.at(-1)).toEqual(["failed", "Not saved yet. Down"]);
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    page.close();
    await vi.advanceTimersByTimeAsync(60_000);
    hq.refuse = null;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(hq.text()).toBe("only here");
  });

  it("gives back what was written when the page is not theirs any more", async () => {
    const lost: string[] = [];
    const page = syncPage("p", {
      canWrite: true,
      tell: () => {},
      onLost: (doc) => lost.push(doc.getText("t").toString()),
    });
    await page.ready;
    await vi.advanceTimersByTimeAsync(200);
    hq.refuse = new TypeError("Failed to fetch");
    type(page, "an hour of work");
    await vi.advanceTimersByTimeAsync(5_000);
    hq.refuse = new HqServerError("That file no longer exists", 404);
    emitRealtime("connected", "{}");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(lost).toEqual(["an hour of work"]);
    expect(device.pages.size).toBe(0);
    page.close();

    // Whoever wrote nothing has nothing to hear of.
    const reader = syncPage("p", {
      canWrite: true,
      tell: () => {},
      onLost: () => lost.push("again"),
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(lost).toHaveLength(1);
    reader.close();
  });
});
