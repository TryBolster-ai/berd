import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { checkOperations } from "../../server/files/agent/operations.mjs";
import {
  numbers,
  numbersIn,
  startWith,
} from "../src/commands/document/blocks.js";
import {
  changesBetween,
  mergeLetters,
} from "../src/commands/document/changes.js";
import { placesOf } from "../src/commands/document/finding.js";
import {
  readMarks,
  withoutMarks,
  writeMarks,
} from "../src/commands/document/marks.js";
import { shorten } from "../src/commands/document/read.js";
import { eachOnce, isAmount } from "../src/commands/document/tables.js";
import { HELPERS } from "../src/commands/document.js";

/** What a text is after its changes, made from the last to the first as the steps do. */
const change = (before, after) => {
  const letters = [...before];
  for (const { from, to, words } of changesBetween(before, after).reverse())
    letters.splice(from, to - from, ...words);
  return letters.join("");
};

test("marks say how words look, and come back the same", () => {
  assert.deepEqual(readMarks("Due **12 May**, *not* later"), [
    { text: "Due " },
    { bold: true, text: "12 May" },
    { text: ", " },
    { italic: true, text: "not" },
    { text: " later" },
  ]);
  assert.deepEqual(readMarks("See [the **plan**](https://a.b/c_(d))"), [
    { text: "See " },
    { link: "https://a.b/c_(d)", text: "the " },
    { link: "https://a.b/c_(d)", bold: true, text: "plan" },
  ]);
  for (const text of [
    "plain",
    "**a** *b* ***c***",
    "[a](https://b.c) d",
    "one<br>two",
    "2 \\* 3 \\* 4",
  ])
    assert.equal(writeMarks(readMarks(text)), text);
});

test("a sign that is only a sign stays one", () => {
  for (const text of ["2 * 3 * 4", "5*", "a[1] and (b)", "\\", "** **"]) {
    const pieces = readMarks(writeMarks([{ text }]));
    assert.equal(pieces.map((piece) => piece.text).join(""), text);
    assert.ok(pieces.every((piece) => Object.keys(piece).length === 1));
  }
  assert.equal(readMarks("2 * 3 * 4").length, 1);
  assert.equal(withoutMarks("**a** [b](https://c.d)"), "a b");
});

test("only the words that are different change", () => {
  assert.deepEqual(
    changesBetween("The old roof leaks.", "The new roof leaks."),
    [{ from: 4, to: 7, words: "new" }],
  );
  assert.deepEqual(changesBetween("same", "same"), []);
  for (const [before, after] of [
    ["", "new words"],
    ["all of it goes", ""],
    ["one two three four", "one three two four five"],
    ["Fünf 🙂 Dächer, naïve", "Fünf Dächer 🙂🙂, naïve?"],
    ["a  b", "a b"],
    ["قال هذا", "هذا قال هو"],
  ])
    assert.equal(change(before, after), after);
});

test("words are found however their quotes and dashes are written", () => {
  assert.deepEqual(placesOf("it's 5-6", "So it’s 5–6 days", {}), [
    { from: 3, to: 11 },
  ]);
  assert.deepEqual(placesOf("🙂 b", "a 🙂\u00a0b", {}), [{ from: 2, to: 5 }]);
  assert.deepEqual(placesOf("", "a", {}), []);
  assert.deepEqual(placesOf("aa", "aaaa", {}), [
    { from: 0, to: 2 },
    { from: 2, to: 4 },
  ]);
});

test("a typo is not found inside other words", () => {
  assert.deepEqual(placesOf("hole", "the whole hole", { isWhole: true }), [
    { from: 10, to: 14 },
  ]);
  assert.equal(placesOf("hole", "whole", {}).length, 1);
  assert.equal(placesOf("(a)", "x(a)y", { isWhole: true }).length, 1);
});

test("numbers can come as stretches", () => {
  assert.deepEqual(numbersIn([5, "7-9", "8", "12"]), [5, 7, 8, 9, 12]);
  assert.throws(() => numbersIn(["all"]), /"all" is not a number/);
});

test("a stretch that goes on behind the end means all the rest", () => {
  startWith(["a", "b", "c", "d"]);
  try {
    // Without an end to it this would be a list of a billion numbers.
    assert.deepEqual(numbersIn(["3-999999999"]), [3, 4]);
    // Not there at all is a mistake, which blockAt then finds.
    assert.deepEqual(numbersIn(["9-12"]), [9]);
    assert.deepEqual(numbersIn([7]), [7]);
  } finally {
    numbers.shown = undefined;
  }
});

test("a row that is named twice goes once", () => {
  assert.deepEqual(eachOnce([2, 4, "2", 3]), [4, 3, 2]);
});

test("amounts are told from dates and names", () => {
  for (const text of [
    "1,200",
    "$1.5k",
    "-3",
    "(40)",
    "12 %",
    "€ 1 200",
    "USD 5",
  ])
    assert.ok(isAmount(text), text);
  for (const text of ["2 May", "12-05-2026", "A4", "", "3 pieces"])
    assert.ok(!isAmount(text), text);
});

test("a very long document keeps its headings and the person's place", () => {
  const entries = Array.from({ length: 1_000 }, (_, i) => ({
    number: i + 1,
    isHeading: i % 100 === 0,
    isTheirs: i === 750,
    said: `[${i + 1}] ${"x".repeat(93)}`,
  }));
  const said = shorten(entries, 30_000);
  const text = said.join("\n");
  assert.ok(text.length < 32_000);
  for (const number of [1, 101, 901, 751, 720, 780, 50])
    assert.match(text, new RegExp(`\\[${number}\\] x`));
  assert.match(text, /\[\d+-\d+ left out, too long to show\]/);
  assert.equal(shorten(entries, 1e6).length, 1_000);
});

test("no two helpers have the same name, as they end up side by side", () => {
  const names = HELPERS.map((helper) => helper.name);
  assert.deepEqual(new Set(names).size, names.length);
  assert.ok(names.every(Boolean));
});

test("everything the steps use gets into the editor with them", () => {
  const names = new Set(HELPERS.map((helper) => helper.name));
  const folder = new URL("../src/commands/document/", import.meta.url);
  for (const file of readdirSync(folder)) {
    const code = readFileSync(new URL(file, folder), "utf8");
    // Only what is exported gets there, and only functions do.
    assert.doesNotMatch(code, /^(const|let|function|class) /m, file);
    for (const [, used] of code.matchAll(/^import \{([^}]*)\}/gm))
      for (const name of used.split(",").map((one) => one.trim()))
        if (name) assert.ok(names.has(name), `${name} in ${file}`);
  }
});

test("a wrong value goes back to the model before anything is changed", () => {
  const wrong = (step) => () => checkOperations("document", [step]);
  assert.throws(
    wrong({ do: "addText", paragraphs: [{ text: "a", colour: "red" }] }),
    /there is no "colour" here/,
  );
  assert.throws(
    wrong({ do: "addText", paragraphs: [{ text: "a", align: "middle" }] }),
    /"align" should be left, center, right or justify/,
  );
  assert.throws(wrong({ do: "delete", paragraphs: ["all"] }), /"all" is not a/);
  assert.throws(wrong({ do: "format", look: { bold: true } }), /say which/);
  assert.throws(wrong({ do: "addTable", rows: ["a", "b"] }), /write a list/);
  assert.throws(wrong({ do: "setPage", size: "A9" }), /"size" should be/);
  assert.throws(
    wrong({ do: "formatTable", table: 1, look: { fill: "loud" } }),
    /"fill" should be/,
  );
  for (const [step, what] of [
    // A cell would lose what it says.
    [{ do: "fillTable", table: 1, cells: [{ row: 1, column: 1 }] }, /a "text"/],
    [{ do: "addTable", rows: [[{ text: "a" }]] }, /should be a text/],
    [{ do: "addTable", rows: [Array(64).fill("a")] }, /at most 63 columns/],
    [{ do: "addRows", table: 1, rows: [["a"]], after: -1 }, /from 0/],
    [{ do: "removeRows", table: 1, rows: [0] }, /"rows" should be/],
    [{ do: "removeColumns", table: 1, columns: ["b"] }, /"columns" should be/],
    [{ do: "delete", paragraphs: ["9-5"] }, /"9-5" is not a number/],
    [{ do: "format", words: "a", look: { spaceAfter: 1e9 } }, /up to 400/],
    [{ do: "addContents", levels: 0 }, /from 1 to 9/],
    [{ do: "replaceText", find: "a", replace: "b\nc" }, /on one line/],
  ])
    assert.throws(wrong(step), what);
  assert.deepEqual(
    checkOperations("document", [
      { do: "addText", paragraphs: ["a", { text: "b", list: "clauses" }] },
    ]),
    [{ do: "addText", paragraphs: ["a", { text: "b", list: "clauses" }] }],
  );
});

test("what somebody types while an agent rewrites the paragraph stays", () => {
  const letters = (text, look) => [...text].map((letter) => ({ letter, look }));
  const merged = (read, now, wanted) =>
    mergeLetters({
      read,
      now: letters(now, "now"),
      wanted: letters(wanted, "wanted"),
    });
  const text = (...what) =>
    merged(...what)
      .map(({ letter }) => letter)
      .join("");
  const read = "We move in June.";
  assert.equal(
    text(read, "We move in June. Ben is typ", "We move the office in July."),
    "We move the office in July. Ben is typ",
  );
  // Somewhere before it, and behind a word that the agent changes.
  assert.equal(
    text(read, "Maybe We move in June already.", "We go in July."),
    "Maybe We go in July already.",
  );
  // Words that somebody took out do not come back.
  assert.equal(text(read, "We move.", "They move in June."), "They move.");
  // Both changed the same word: the person's stays.
  assert.equal(
    text(read, "We move in May.", "We will move in July."),
    "We will move in May.",
  );
  // An earlier step of the same answer, which the agent knows about.
  assert.equal(
    text(read, "We all move in June.", "We all move in July."),
    "We all move in July.",
  );
  // A new look on words that stay comes from the agent, and typed ones keep theirs.
  assert.deepEqual(
    merged("a b", "a b c", "a b").map(({ look }) => look),
    ["wanted", "wanted", "wanted", "now", "now"],
  );
  assert.equal(text("", "Ben", "Agent"), "AgentBen");
});
