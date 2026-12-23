import assert from "node:assert/strict";
import { test } from "node:test";
import { createOneGo, piecesOf } from "../src/editor/oneGo.js";
import { oneByOne } from "../src/editor/presses.js";

const NOTE = { isNote: true };
const letter = {
  IsContentChange: () => true,
  IsAdd: () => true,
  GetClass: () => ({ SetCursorPosition() {} }),
};
const other = { IsContentChange: () => false };

/** Hands over pieces as the editor does, and says how long the steps are by now. */
function typing(t) {
  t.mock.timers.enable({ apis: ["Date"] });
  const steps = [];
  let total = 0;
  const oneGo = createOneGo({ steps: () => steps, isNote: (c) => c.isNote });
  return {
    oneGo,
    wait: (ms) => t.mock.timers.tick(ms),
    byOthers: (count) => {
      total += count;
    },
    add(...changes) {
      steps.push({ Position: total, Length: changes.length });
      total += changes.length;
      oneGo.added(changes);
      return steps.map((step) => piecesOf(step).map(({ Length }) => Length));
    },
  };
}

test("letters typed in one go are one step for undo", (t) => {
  const { add, wait } = typing(t);
  add(NOTE, letter);
  wait(200);
  add(NOTE, letter, letter);
  assert.deepEqual(add(NOTE, letter), [[7]]);
});

test("a pause or something else begins a new step", (t) => {
  const { add, wait, oneGo } = typing(t);
  add(letter);
  wait(1500);
  assert.deepEqual(add(letter), [[1], [1]]);
  assert.deepEqual(add(other), [[1], [1], [1]]);
  assert.deepEqual(add(letter), [[1], [1], [1], [1]]);
  oneGo.end();
  assert.deepEqual(add(letter), [[1], [1], [1], [1], [1]]);
});

test("a small letter that becomes a capital belongs to the typing", (t) => {
  const { add } = typing(t);
  add(letter, letter);
  assert.deepEqual(add(letter, other, letter, letter), [[6]]);
  assert.deepEqual(add(other, letter), [[6], [2]]);
});

test("somebody else in between does not begin a new step", (t) => {
  const { add, byOthers } = typing(t);
  add(letter, letter);
  byOthers(3);
  add(letter);
  assert.deepEqual(add(letter), [[2, 2]]);
  byOthers(1);
  assert.deepEqual(add(letter), [[2, 2, 1]]);
});

test("a long text is more than one step", (t) => {
  const { add } = typing(t);
  let lengths = [];
  for (let i = 0; i < 100; i++) lengths = add(letter);
  assert.deepEqual(lengths, [[60], [40]]);
});

/** Something that takes a while, and does nothing when it is pressed meanwhile. */
function slow(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const done = [];
  let isBusy = false;
  const target = {
    undo(what) {
      isBusy = true;
      done.push(what);
    },
  };
  const presses = oneByOne({ target, names: ["undo"], isBusy: () => isBusy });
  return {
    target,
    done,
    presses,
    finish() {
      isBusy = false;
      t.mock.timers.tick(20);
    },
    wait: (ms) => t.mock.timers.tick(ms),
  };
}

test("quick presses take their turns", (t) => {
  const { target, done, finish, presses } = slow(t);
  for (const press of ["one", "two", "three"]) target.undo(press);
  assert.deepEqual(done, ["one"]);
  finish();
  assert.deepEqual(done, ["one", "two"]);
  assert.equal(presses.isWaiting(), true);
  finish();
  assert.equal(presses.isWaiting(), false);
  assert.deepEqual(done, ["one", "two", "three"]);
});

test("a press that waited too long is dropped", (t) => {
  const { target, done, finish, wait } = slow(t);
  target.undo("one");
  target.undo("two");
  wait(4000);
  finish();
  assert.deepEqual(done, ["one"]);
});

test("presses can be forgotten", (t) => {
  const { target, done, finish, presses } = slow(t);
  target.undo("one");
  target.undo("two");
  presses.forget();
  finish();
  assert.deepEqual(done, ["one"]);
});
