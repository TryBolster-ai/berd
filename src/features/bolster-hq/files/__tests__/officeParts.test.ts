import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type FrameSays, talkTo } from "../editors/office/conversation";
import type { LiveList } from "../editors/office/list";
import { placeIn } from "../editors/office/spots";
import { startingPoint } from "../editors/office/startingPoint";
import { fileApi } from "../api";
import type { HqFile } from "../types";

/** A frame that says what it wants, and what HQ answers it. */
function frame(answers: Partial<FrameSays>) {
  let port: MessagePort | null = null;
  const window = {
    postMessage: (what: unknown, to: string, [given]: MessagePort[]) => {
      expect([what, to]).toEqual([{ office: 1 }, "http://office"]);
      port = given;
    },
  } as unknown as Window;
  const hq = talkTo(window, "http://office", answers as FrameSays);
  const heard: unknown[] = [];
  const given = port as unknown as MessagePort;
  given.onmessage = ({ data }) => void heard.push(data);
  return { hq, heard, say: (data: object) => given.postMessage(data) };
}
const arrived = <T>(look: () => T) =>
  vi.waitFor(() => {
    const value = look();
    if (!value) throw new Error("not yet");
    return value;
  });

test("answers find the question they belong to", async () => {
  const { hq, heard, say } = frame({});
  const read = hq.ask("read");
  const run = hq.ask("run", []);
  await arrived(() => heard.length === 2);
  say({ id: 2, error: { code: "readonly", message: "No" } });
  say({ id: 1, answer: "words" });
  await expect(run).rejects.toMatchObject({ code: "readonly", message: "No" });
  expect(await read).toBe("words");
});

test("the frame gets an answer, or hears why there is none", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { heard, say } = frame({
    mayWrite: async (seen) => seen === 3,
    getMedia: async () => {
      throw new Error("That picture is not there");
    },
  });
  say({ id: 1, say: "mayWrite", what: 3 });
  say({ id: 2, say: "getMedia", what: "x" });
  // Only what is on the list, and nothing that every object has.
  say({ id: 3, say: "constructor" });
  await arrived(() => heard.length === 3);
  expect(heard).toEqual(
    expect.arrayContaining([
      { id: 1, answer: true },
      expect.objectContaining({
        id: 2,
        error: { code: "failed", message: "That picture is not there" },
      }),
      expect.objectContaining({
        id: 3,
        error: expect.objectContaining({ code: "failed" }),
      }),
    ]),
  );
});

test("whoever waits for an editor that is closed is told so", async () => {
  const { hq } = frame({});
  const saved = hq.ask("exportFile", "typed");
  hq.close();
  await expect(saved).rejects.toMatchObject({ code: "closed" });
});

test("links to a place are understood in each kind", () => {
  expect(placeIn("sheet", "Budget!b4:c9")).toEqual({
    sheet: "Budget",
    range: "B4:C9",
  });
  expect(placeIn("sheet", "B4")).toEqual({ sheet: null, range: "B4" });
  expect(placeIn("sheet", "somewhere")).toBeNull();
  expect(placeIn("slides", "slide=3")).toEqual({ slide: 2, quote: "" });
  expect(placeIn("slides", "slide=0")).toBeNull();
  expect(placeIn("document", "the roof")).toEqual({ quote: "the roof", at: 0 });
});

const file = { id: "f1", ext: "docx" } as HqFile;
const base = new ArrayBuffer(3);
const listThat = (...answers: { base: string; canEdit: boolean }[]) =>
  ({
    open: vi.fn(async () => answers.shift()),
    base: async () => base,
  }) as unknown as LiveList;

beforeEach(() => {
  vi.spyOn(fileApi, "bytes").mockResolvedValue({
    arrayBuffer: async () => new ArrayBuffer(4),
  } as Blob);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("the first one opens the file, and the next ones what it made of it", async () => {
  const first = await startingPoint(
    file,
    listThat({ base: "make", canEdit: true }),
    () => {},
    () => {},
  );
  expect(first).toMatchObject({ live: true, canEdit: true });
  expect(first.bytes?.byteLength).toBe(4);
  const next = await startingPoint(
    file,
    listThat({ base: "ready", canEdit: false }),
    () => {},
    () => {},
  );
  expect(next).toEqual({ live: true, canEdit: false, base });
});

test("whoever comes while it is made waits, and asks again when nothing comes", async () => {
  vi.useFakeTimers();
  let isMade = () => {};
  const list = listThat(
    { base: "wait", canEdit: true },
    { base: "wait", canEdit: true },
    { base: "ready", canEdit: true },
  );
  const started = startingPoint(
    file,
    list,
    (tell) => {
      isMade = tell;
    },
    () => {},
  );
  await vi.advanceTimersByTimeAsync(6_000);
  expect(list.open).toHaveBeenCalledTimes(2);
  isMade();
  expect(await started).toMatchObject({ base });
});

test("somebody who looks alone follows once the first one edits", async () => {
  let tell = () => {};
  const onFollow = vi.fn();
  const from = await startingPoint(
    file,
    listThat({ base: "alone", canEdit: false }),
    (given) => {
      tell = given;
    },
    onFollow,
  );
  expect(from).toMatchObject({ live: false, canEdit: false });
  tell();
  expect(onFollow).toHaveBeenCalled();
});
