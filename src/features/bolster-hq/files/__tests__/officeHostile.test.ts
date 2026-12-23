import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type FrameSays, talkTo } from "../editors/office/conversation";
import { itemFrom, linkFrom, mayBeSaid } from "../editors/office/fromFrame";

/* What code in the editors' frame could try, if a file ever got some to run in there. */

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const bytes = new Uint8Array([1]);
const LONG = "x".repeat(1_000_000);

test.each<[keyof FrameSays, unknown]>([
  ["putBase", bytes],
  ["mayWrite", 0],
  ["putMedia", { name: "a.png", bytes }],
  ["getMedia", "a.png"],
  ["send", { kind: "changes", seen: 3, done: true, body: { changes: [] } }],
  ["send", { kind: "lock", body: null }],
  ["doneWriting", undefined],
  ["unsent", true],
  ["cursor", '{"cursor":"12"}'],
  ["selection", null],
  ["selection", { text: "a", about: "a", place: { quote: "a" } }],
  ["comment", undefined],
  ["presenting", false],
  ["openLink", "https://example.com"],
  ["press", "j"],
  ["problem", { code: "picture", text: "No" }],
])("the editor may say %s", (say, what) => {
  expect(mayBeSaid(say, what)).toBe(true);
});

test.each<[string, unknown]>([
  ["constructor", undefined],
  ["__proto__", undefined],
  ["putBase", "text"],
  ["mayWrite", "3"],
  ["mayWrite", Number.NaN],
  ["putMedia", { name: { toString: "x" }, bytes }],
  ["putMedia", null],
  ["getMedia", LONG],
  ["send", null],
  ["send", { kind: "join" }],
  ["send", { kind: ["changes", "leave"] }],
  ["send", { kind: "changes", seen: "all" }],
  ["cursor", LONG],
  // React would stop the whole screen at an object where there should be words.
  ["selection", { text: { a: 1 }, about: "a", place: null }],
  ["selection", { text: LONG, about: "a", place: null }],
  ["selection", { text: "a", about: "a", place: { quote: LONG } }],
  ["problem", { code: "x", text: { a: 1 } }],
  // Enter, or anything else that would press a button for somebody.
  ["press", "Enter"],
  ["press", "k"],
  ["openLink", ["https://example.com"]],
])("it may not say %s with %j", (say, what) => {
  expect(mayBeSaid(say, what)).toBe(false);
});

test("a place that goes round in a circle is no place", () => {
  const place: Record<string, unknown> = {};
  place.place = place;
  expect(mayBeSaid("selection", { text: "a", about: "a", place })).toBe(false);
});

test("an entry cannot name another tab or another file", () => {
  const item = { kind: "changes" as const, body: 1, clientId: "ben", n: 99 };
  expect(itemFrom(item)).toEqual({ kind: "changes", body: 1 });
});

test("a link only leads to another place", () => {
  expect(linkFrom("https://example.com/a?b=c#d")).toBe(
    "https://example.com/a?b=c#d",
  );
  expect(linkFrom(" HTTP://example.com")).toBe("http://example.com/");
  expect(linkFrom("mailto:ana@example.com")).toBe("mailto:ana@example.com");
  for (const url of [
    "javascript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "tauri://localhost",
    "//example.com",
    "",
  ])
    expect(linkFrom(url), url).toBeNull();
  // The person sees where it really goes, and not letters that look like it.
  expect(linkFrom("https://аpple.com")).toBe("https://xn--pple-43d.com/");
});

test("an answer of the wrong kind is a problem and not an answer", async () => {
  let port: MessagePort | null = null;
  const target = {
    postMessage: (_what: unknown, _to: string, [given]: MessagePort[]) => {
      port = given;
    },
  } as unknown as Window;
  const hq = talkTo(target, "http://office", {} as FrameSays);
  const given = port as unknown as MessagePort;
  const written = hq.ask("exportFile");
  const read = hq.ask("read");
  given.postMessage(null);
  given.postMessage(7);
  given.postMessage({ id: "constructor" });
  given.postMessage({ id: 1, answer: { bytes: "<script>", seq: 1 } });
  given.postMessage({ id: 2, error: { code: {}, message: { a: 1 } } });
  await expect(written).rejects.toMatchObject({ code: "failed" });
  const problem = await read.catch((err) => err);
  expect(problem).toBeInstanceOf(Error);
  expect(typeof problem.message).toBe("string");
  hq.close();
});
