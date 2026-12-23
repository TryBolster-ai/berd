import { expect, test } from "vitest";
import {
  createHighlighter,
  loadHighlighter,
} from "../editors/text/highlighting";

const load = async (text: string) => {
  const highlighter = await loadHighlighter("ts", false);
  if (!highlighter) throw new Error("no highlighter");
  highlighter.update(text.split("\n"));
  return highlighter;
};
const colorsOf = (h: Awaited<ReturnType<typeof load>>, line: number) =>
  new Set(h.pieces(line)?.map((p) => p.color));

test("an edit colours the lines after it again, and only when it matters", async () => {
  const lines = ["const a = 1;", "const b = 2;", "const c = 3;"];
  const h = await load(lines.join("\n"));
  while (!h.advance(3, 1_000));
  const last = h.pieces(2);
  // Letters are never lost.
  expect(last?.map((p) => p.text).join("")).toBe(lines[2]);
  h.update([lines[0], "const bb = 22;", lines[2]]);
  h.advance(3, 1_000);
  expect(h.pieces(2)).toBe(last);
  // A comment that starts above makes all of it a comment.
  h.update(["/*", ...lines]);
  h.advance(4, 1_000);
  expect(colorsOf(h, 3).size).toBe(1);
  expect(h.pieces(3)).not.toBe(last);
});

test("stops when its time is up and goes on later", async () => {
  const h = await load(
    Array(5_000).fill("const a = { b: [1, 'x'] };").join("\n"),
  );
  expect(h.advance(5_000, 0)).toBe(false);
  expect(h.pieces(4_999)).toBeNull();
  while (!h.advance(5_000, 50));
  expect(h.pieces(4_999)).not.toBeNull();
});

test("plain text and unknown kinds have no colours", async () => {
  expect(await loadHighlighter("txt", false)).toBeNull();
  expect(await loadHighlighter("nothing", true)).toBeNull();
});

/** A language whose first `slow` tries at a line run out of time half way. */
function slowGrammar(slow: number) {
  const START = { name: "start", equals: (o: unknown) => o === START };
  const HALF = { name: "half", equals: (o: unknown) => o === HALF };
  const from: string[] = [];
  let left = slow;
  const grammar = {
    tokenizeLine2: (_: string, before: { name: string }) => {
      from.push(before.name);
      const stoppedEarly = left > 0;
      left -= 1;
      const ruleStack = stoppedEarly ? HALF : START;
      return { tokens: [0, 0], ruleStack, stoppedEarly };
    },
  };
  const textmate = {
    INITIAL: START,
    EncodedTokenMetadata: { getForeground: () => 0 },
  };
  const h = createHighlighter(
    ...([grammar, ["#000"], textmate] as unknown as Parameters<
      typeof createHighlighter
    >),
  );
  h.update(["a", "b"]);
  return { h, from };
}

test("a line that ran out of time is tried again", () => {
  const { h, from } = slowGrammar(2);
  expect(h.advance(2, 1_000)).toBe(true);
  // Twice in vain, then the first line and the second.
  expect(from).toEqual(["start", "start", "start", "start"]);
});

test("a line that never gets done does not spoil the ones below it", () => {
  const { h, from } = slowGrammar(6);
  expect(h.advance(2, 1_000)).toBe(true);
  expect(from).toHaveLength(7);
  expect(from.at(-1)).toBe("start");
  expect(
    h
      .pieces(0)
      ?.map((p) => p.text)
      .join(""),
  ).toBe("a");
});
