import assert from "node:assert/strict";
import { test } from "node:test";
import { findCells, readRange, writeRange } from "../src/places/grid.js";
import {
  findParagraph,
  findWords,
  placeOfParagraph,
  placeOfWords,
} from "../src/places/words.js";

const REPORT = [
  "Site visit",
  "The roof on the north side needs new flashing.",
  "The roof on the south side needs new tiles.",
  "Price: 40",
];
const about = (paragraph, words) =>
  placeOfWords(REPORT, {
    words,
    paragraph,
    into: REPORT[paragraph].indexOf(words),
  });

test("words are found where they were", () => {
  assert.deepEqual(findWords(REPORT, about(2, "side needs")), {
    paragraph: 2,
    nth: 0,
    words: "side needs",
  });
});

test("the same words twice are told apart by what is around them", () => {
  const place = about(2, "The roof");
  const now = ["The roof is old.", "The roof is wet.", ...REPORT];
  assert.equal(findWords(now, place).paragraph, 4);
});

test("words of the same paragraph are counted", () => {
  const text = ["one two one two one"];
  const place = placeOfWords(text, { words: "one", paragraph: 0, into: 8 });
  assert.equal(findWords(text, place).nth, 1);
});

test("words that somebody changed are found between their neighbours", () => {
  const place = about(1, "new flashing");
  const now = REPORT.with(1, "The roof on the north side needs lead work.");
  assert.deepEqual(findWords(now, place), {
    paragraph: 1,
    nth: 0,
    words: "lead work",
  });
});

test("words that were deleted lead to where they were, with nothing to select", () => {
  const place = about(1, "new flashing");
  const now = REPORT.with(1, "The roof on the north side needs .");
  assert.equal(findWords(now, place).words, "");
  assert.equal(findWords(now, place).paragraph, 1);
});

test("a short word is not taken for the same word in another text", () => {
  const place = about(3, "40");
  assert.equal(findWords(["In 40 days it will rain, they said."], place), null);
});

test("words from a link have no neighbours and are found anywhere", () => {
  assert.equal(findWords(REPORT, { words: "40" }).paragraph, 3);
  assert.equal(findWords(REPORT, { words: "never" }), null);
});

const PRICES = [
  ["Item", "Qty", "Price"],
  ["Shingles", "40", "30"],
  ["Flashing", "12", "18.5"],
  ["Labour", "12", "95"],
];
const grid = (rows) => ({ top: 0, left: 0, rows });
const FLASHING = {
  down: 0,
  along: 0,
  text: "12",
  row: "Flashing",
  column: "Qty",
};
const WAS = { top: 2, left: 1 };

test("a cell is found after sorting and new rows", () => {
  const [head, ...rest] = PRICES;
  const now = grid([head, ["Nails", "12", "1"], ...rest.reverse()]);
  assert.deepEqual(findCells(now, WAS, FLASHING), { top: 3, left: 1 });
});

test("a cell is found when a column was put in before it", () => {
  const now = grid(PRICES.map(([item, ...rest]) => [item, "", ...rest]));
  assert.deepEqual(findCells(now, WAS, FLASHING), { top: 2, left: 2 });
});

test("a number that somebody changed is still the same cell", () => {
  const now = grid(PRICES.with(2, ["Flashing", "99", "18.5"]));
  assert.deepEqual(findCells(now, WAS, FLASHING), WAS);
});

test("a cell whose row was deleted is gone", () => {
  const now = grid([PRICES[0], ["Shingles", "40", "30"]]);
  assert.equal(findCells(now, WAS, FLASHING), null);
});

test("an empty cell far from everything stays where it was", () => {
  const nothing = { down: 0, along: 0, text: "", row: "", column: "" };
  const was = { top: 19, left: 10 };
  assert.deepEqual(findCells(grid(PRICES), was, nothing), was);
});

test("ranges are read and written as people know them", () => {
  for (const range of ["A1", "B7", "Z3:AB9", "AAA1:AAB2"])
    assert.equal(writeRange(readRange(range)), range);
  assert.equal(readRange("B:B"), null);
});

test("the same number in another row is not the cell whose row was deleted", () => {
  const now = grid([PRICES[0], PRICES[1], PRICES[3]]);
  assert.equal(findCells(now, WAS, FLASHING), null);
});

test("a long selection keeps its beginning and its end, over several paragraphs too", () => {
  const long = `Start ${"filler words that go on ".repeat(12)}the very end.`;
  const paragraphs = ["Title", long, "Another one follows.", "Bye"];
  const words = `${long}\r\nAnother one`;
  const place = placeOfWords(paragraphs, { words, paragraph: 1, into: 0 });
  assert.ok(place.words.length <= 200);
  const found = findWords(paragraphs, place);
  assert.equal(found.paragraph, 1);
  assert.equal(found.nth, 0);
  assert.ok(found.words.startsWith("Start filler"));
  assert.equal(found.last.paragraph, 2);
  assert.equal(found.last.words, "Another one");

  const inOne = placeOfWords(paragraphs, {
    words: long,
    paragraph: 1,
    into: 0,
  });
  const other = findWords(["Something new above", ...paragraphs], inOne);
  assert.equal(other.paragraph, 2);
  assert.equal(other.last.paragraph, 2);
  assert.ok(other.last.words.endsWith("the very end."));
});

test("a row of a table is found from its first cell to its last", () => {
  const cells = ["Item", "Qty", "Price", "Shingles", "40", "1200"];
  const place = placeOfWords(cells, {
    words: "Shingles\t40\t1200",
    paragraph: 3,
    into: 0,
  });
  const found = findWords(cells, place);
  assert.deepEqual([found.paragraph, found.words], [3, "Shingles"]);
  assert.deepEqual([found.last.paragraph, found.last.words], [5, "1200"]);
});

test("a picture is found by the words around it", () => {
  const before = ["Report", "The roof is old.", "", "The end."];
  const place = placeOfParagraph(before, 2);
  const after = ["Report", "", "New here.", "The roof is old.", "", "The end."];
  assert.equal(findParagraph(after, [1, 4], place), 4);
  assert.equal(findParagraph(after, [], place), null);
  assert.equal(findParagraph(["Other", ""], [1], place), null);
  // Alone in its file it has nothing around it.
  assert.equal(findParagraph([""], [0], placeOfParagraph([""], 0)), 0);
});
