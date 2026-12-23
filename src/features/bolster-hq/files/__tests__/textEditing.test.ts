import { expect, test } from "vitest";
import { widestLine } from "../editors/text/columns";
import {
  type Edit,
  indentOf,
  lineAndColumn,
  placeIn,
  startOfLine,
} from "../editors/text/editing";
import { readText, writeText } from "../editors/text/encoding";
import { findAll, findQuote, nextFrom } from "../editors/text/finding";
import { editFor } from "../editors/text/keys";
import { cutAtMarks, marksIn } from "../editors/text/marks";

/** The text after a key, with | where the caret is, or [ ] around what is selected. */
function press(before: string, key: string, more = {}, unit = "  ") {
  const start = before.search(/[|[]/);
  const end = before.includes("]") ? before.indexOf("]") - 1 : start;
  const text = before.replace(/[|[\]]/g, "");
  const edit = editFor(
    { key, shiftKey: false, altKey: false, mod: false, ...more },
    text,
    [start, end],
    unit,
  ) as Edit;
  const after = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  const [a, b] = edit.select;
  return a === b
    ? `${after.slice(0, a)}|${after.slice(a)}`
    : `${after.slice(0, a)}[${after.slice(a, b)}]${after.slice(b)}`;
}

test("Tab goes to the next stop, and moves selected lines in", () => {
  expect(press("a|", "Tab")).toBe("a |");
  expect(press("ab|", "Tab")).toBe("ab  |");
  expect(press("|x", "Tab", {}, "\t")).toBe("\t|x");
  expect(press("a[b\n\ncd]\ne", "Tab")).toBe("  a[b\n\n  cd]\ne");
  // Only the start of the last line is selected, so it stays.
  expect(press("[ab\n]cd", "Tab")).toBe("  [ab\n]cd");
});

test("Shift and Tab moves lines out, as far as they go", () => {
  const shift = { shiftKey: true };
  expect(press("    a|", "Tab", shift)).toBe("  a|");
  expect(press(" a|", "Tab", shift)).toBe("a|");
  expect(press("\ta|", "Tab", shift)).toBe("a|");
  expect(press("  [a\n b\nc]", "Tab", shift)).toBe("[a\nb\nc]");
});

test("Enter keeps the depth, and goes deeper where something opens", () => {
  expect(press("  a|", "Enter")).toBe("  a\n  |");
  expect(press("if (x) {|", "Enter")).toBe("if (x) {\n  |");
  expect(press("  f(|)", "Enter")).toBe("  f(\n    |\n  )");
  expect(press("def a():|", "Enter", {}, "    ")).toBe("def a():\n    |");
});

test("the step in is the one the file has", () => {
  expect(indentOf("a\n\tb\n\t\tc", "js")).toBe("\t");
  expect(indentOf("a\n    b\n        c", "js")).toBe("    ");
  expect(indentOf("a\n  b\n    c", "js")).toBe("  ");
  expect(indentOf("", "go")).toBe("\t");
});

test("a caret stays with its words when someone else's save comes in", () => {
  const before = "one\ntwo\nthree";
  const caret = before.indexOf("three") + 2;
  const after = "zero\none\ntwo\nthree";
  expect(after.slice(0, placeIn(before, after, caret))).toBe(
    "zero\none\ntwo\nth",
  );
  expect(placeIn("abc", "abcd", 1)).toBe(1);
  expect(placeIn("abc", "", 2)).toBe(0);
});

test("lines and columns count from 1", () => {
  expect(lineAndColumn("ab\ncd", 0)).toEqual({ line: 1, column: 1 });
  expect(lineAndColumn("ab\ncd", 2)).toEqual({ line: 1, column: 3 });
  expect(lineAndColumn("ab\ncd", 4)).toEqual({ line: 2, column: 2 });
  expect(startOfLine("ab\ncd", 2)).toBe(3);
  expect(startOfLine("ab\ncd", 9)).toBe(5);
});

const bytes = (...list: number[]) => new Uint8Array(list);

test("old encodings can be read", () => {
  expect(readText(bytes(0x63, 0x61, 0x66, 0xe9)).text).toBe("café");
  expect(readText(bytes(0xff, 0xfe, 0x41, 0, 0x42, 0)).text).toBe("AB");
});

test("a file is saved with the line ends and the mark it had", () => {
  const encoded = new TextEncoder().encode("\ufeffa\r\nb\r\n");
  const { text, format } = readText(encoded);
  expect(text).toBe("a\nb\n");
  expect(writeText(text, format).size).toBe(encoded.length);
  const plain = readText(new TextEncoder().encode("a\nb"));
  expect(writeText(plain.text, plain.format).size).toBe(3);
});

test("finding ignores capitals until someone uses one", () => {
  expect(findAll("Cat cat", "cat").length).toBe(2);
  expect(findAll("Cat cat", "Cat").length).toBe(1);
  expect(findAll("a.b axb", "a.b")).toEqual([{ from: 0, to: 3 }]);
  expect(nextFrom(findAll("x a x", "x"), 1)).toBe(1);
  expect(nextFrom(findAll("x a x", "x"), 5)).toBe(0);
});

test("a comment finds its quote again, the one closest to where it was", () => {
  const text = "go\nstop\nmore\nstop";
  const anchor = { quote: "stop", line: 4 };
  expect(findQuote(text, anchor, 12)).toEqual({ from: 13, to: 17 });
  expect(findQuote("all gone", anchor, 0)).toBeNull();
});

test("marks cut through colours without changing the letters", () => {
  const pieces = [{ text: "const", color: "red" }, { text: " x" }];
  const cut = cutAtMarks(pieces, [{ from: 3, to: 6, kind: "found" }]);
  expect(cut.map((p) => [p.text, p.mark])).toEqual([
    ["con", undefined],
    ["st", "found"],
    [" ", "found"],
    ["x", undefined],
  ]);
  expect(marksIn([{ from: 8, to: 12, kind: "here" }], 5, 10)).toEqual([
    { from: 3, to: 7, kind: "here" },
  ]);
});

test("tabs and wide letters count for how wide a line is", () => {
  expect(widestLine(["ab", "\tx", "漢字"], 4)).toBe(5);
});
