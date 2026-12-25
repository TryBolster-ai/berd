import { describe, expect, it } from "vitest";
import { diffRows, fileDiffFromContent } from "./fileDiff";

const textContent = (text: string) => ({
  type: "content",
  content: { type: "text", text },
});

describe("fileDiffFromContent", () => {
  it("takes the diff an agent sends", () => {
    expect(
      fileDiffFromContent({
        type: "diff",
        path: "/work/a.ts",
        oldText: "a",
        newText: "b",
      }),
    ).toEqual({ path: "/work/a.ts", oldText: "a", newText: "b" });
    expect(
      fileDiffFromContent({ type: "diff", path: "/work/a.ts", newText: "b" }),
    ).toEqual({ path: "/work/a.ts", oldText: null, newText: "b" });
  });

  it("reads the ones goose writes into text", () => {
    expect(
      fileDiffFromContent(textContent("+++ /work/new.txt\nhello\n")),
    ).toEqual({ path: "/work/new.txt", oldText: null, newText: "hello\n" });
    expect(
      fileDiffFromContent(
        textContent("--- /work/a b.txt\none\ntwo\n+++ /work/a b.txt\none\n2"),
      ),
    ).toEqual({
      path: "/work/a b.txt",
      oldText: "one\ntwo",
      newText: "one\n2",
    });
  });

  it.each([
    "an ordinary answer",
    "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-a\n+b",
    "--- /work/a.ts\n+++ /work/a.ts\n@@ -1 +1 @@\n-a\n+b",
    "+++ /work/a.ts\n@@ -1 +1 @@\n-a\n+b",
    "--- /work/a.ts\nonly the old text",
    "first a line\n+++ /work/a.ts\nx",
  ])("leaves the output of a command as it came: %j", (text) => {
    expect(fileDiffFromContent(textContent(text))).toBeNull();
  });

  it.each([
    null,
    "text",
    { type: "diff", path: 1 },
    { type: "terminal" },
  ])("is nothing for %j", (item) => {
    expect(fileDiffFromContent(item)).toBeNull();
  });
});

/** Rows as they are read: a sign, then the text; `…3` for folded lines. */
function read(oldText: string | null, newText: string): string[] {
  return diffRows({ oldText, newText }).map((row) =>
    row.kind === "gap"
      ? `…${row.count}`
      : `${{ same: " ", added: "+", removed: "-" }[row.kind]}${row.text}`,
  );
}

describe("diffRows", () => {
  it("shows a whole file as new lines", () => {
    expect(read(null, "a\nb\n")).toEqual(["+a", "+b"]);
  });

  it("shows every line of an emptied file as gone", () => {
    expect(read("a\nb\n", "")).toEqual(["-a", "-b"]);
  });

  it("keeps lines that stayed between two changes", () => {
    expect(read("a\nb\nc\nd", "a\nB\nc\nD")).toEqual([
      " a",
      "-b",
      "+B",
      " c",
      "-d",
      "+D",
    ]);
  });

  it("finds a line that was put in without calling its neighbours changed", () => {
    expect(read("a\nb\nc", "a\nx\nb\nc")).toEqual([" a", "+x", " b", " c"]);
  });

  it("folds unchanged lines that are far away and says how many", () => {
    const lines = Array.from({ length: 20 }, (_, index) => `${index}`);
    const changed = lines.map((line) => (line === "10" ? "ten" : line));
    expect(read(lines.join("\n"), changed.join("\n"))).toEqual([
      "…7",
      " 7",
      " 8",
      " 9",
      "-10",
      "+ten",
      " 11",
      " 12",
      " 13",
      "…6",
    ]);
  });

  it("says that nothing changed when nothing did", () => {
    expect(read("a\nb", "a\nb\n")).toEqual(["…2"]);
  });

  it("does not leave out a line of a file that is too big to compare", () => {
    const before = Array.from({ length: 1_100 }, (_, index) => `old ${index}`);
    const after = Array.from({ length: 1_100 }, (_, index) => `new ${index}`);
    const rows = read(before.join("\n"), after.join("\n"));
    expect(rows).toHaveLength(2_200);
    expect(rows[0]).toBe("-old 0");
    expect(rows.at(-1)).toBe("+new 1099");
  });
});
