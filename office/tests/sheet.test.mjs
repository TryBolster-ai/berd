import assert from "node:assert/strict";
import { test } from "node:test";
import { boxFrom, lettersOf } from "../src/commands/sheet/address.js";
import { placesOf } from "../src/commands/sheet.js";
import { grow, shrink } from "../src/editor/lines.js";

test("columns have letters, and rows of values fill a box of cells", () => {
  assert.deepEqual([1, 26, 27, 52, 703].map(lettersOf), [
    "A",
    "Z",
    "AA",
    "AZ",
    "AAA",
  ]);
  assert.equal(boxFrom("B2", [["a", "b", "c"], ["d"]]), "B2:D3");
  assert.equal(boxFrom("Z1", [["a", "b"]]), "Z1:AA1");
  assert.throws(() => boxFrom("B", [["a"]]), /not a cell/);
});

const A = "Budget";
const whole = { sheet: A, whole: true };

test("steps ask for the cells they write to, and for a sheet when they move things", () => {
  assert.deepEqual(
    placesOf([
      { do: "setCells", sheet: A, cells: { B2: 1 } },
      { do: "setRows", sheet: A, at: "C1", rows: [[1, 2]] },
    ]),
    [
      { sheet: A, range: "B2" },
      { sheet: A, range: "C1:D1" },
    ],
  );
  assert.deepEqual(
    placesOf([
      { do: "setCells", sheet: A, cells: { B2: 1 } },
      { do: "remove", sheet: A, range: "3:3" },
    ]),
    [whole],
  );
  const many = Object.fromEntries(
    Array.from({ length: 60 }, (_, i) => [`A${i + 1}`, i]),
  );
  assert.deepEqual(placesOf([{ do: "setCells", sheet: A, cells: many }]), [
    whole,
  ]);
  // A name reads rows that somebody else could move.
  assert.deepEqual(
    placesOf([{ do: "nameCells", sheet: A, range: "A1:A3", name: "x" }]),
    [{ newName: true }, whole],
  );
});

test("a sheet that the same steps make or rename is not asked for by its new name", () => {
  assert.deepEqual(
    placesOf([
      { do: "addSheet", name: "New" },
      { do: "setRows", sheet: "new", at: "A1", rows: [[1]] },
    ]),
    [{ newSheet: true }],
  );
  assert.deepEqual(
    placesOf([
      { do: "changeSheet", sheet: A, name: "Costs" },
      { do: "setCells", sheet: "Costs", cells: { B2: 1 } },
    ]),
    [whole],
  );
});

test("what a chart reads grows and shrinks with rows that come and go", () => {
  assert.deepEqual(grow([2, 5], 1, 2), [4, 7]);
  assert.deepEqual(grow([2, 5], 3, 2), [2, 7]);
  assert.deepEqual(grow([2, 5], 6, 2), [2, 5]);
  assert.deepEqual(shrink([2, 5], 0, 1), [0, 3]);
  assert.deepEqual(shrink([2, 5], 4, 9), [2, 3]);
  assert.deepEqual(shrink([2, 5], 7, 9), [2, 5]);
  // Nothing of it is left.
  assert.equal(shrink([2, 5], 1, 6), null);
});
