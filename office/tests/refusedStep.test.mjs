import assert from "node:assert/strict";
import { test } from "node:test";
import { mendRefusedStep } from "../src/editor/refusedStep.js";

/** As the editor does it: every step is a point, and letters that follow each other are
    put together. A refusal presses undo. */
function setUp() {
  const history = {
    Points: [],
    Index: -1,
    Can_Undo: () => history.Index >= 0,
    CheckUnionLastPoints() {
      const [a, b] = history.Points.slice(-2);
      if (!a?.letters || !b?.letters) return false;
      history.Points.splice(-2, 2, { letters: a.letters + b.letters });
      history.Index--;
      return true;
    },
  };
  const document = {
    Document_Undo() {
      history.Index--;
    },
  };
  const together = {
    OnEnd_CheckLock: () => false,
    OnCallback_AskLock({ error }) {
      if (!error) return;
      document.Document_Undo();
      history.Points.length = history.Index + 1;
    },
  };
  mendRefusedStep({ document, together, history });
  // What undo.js puts in its place.
  document.Document_Undo = () => assert.fail("everything goes back");
  return {
    together,
    document,
    left: () => history.Points.map((p) => p.letters ?? p.step),
    add(point) {
      history.CheckUnionLastPoints();
      history.Points.push(point);
      history.Index++;
    },
  };
}

test("a refused step goes back, and what was typed before it stays", () => {
  const { together, document, add, left } = setUp();
  const { Document_Undo } = document;
  for (const letters of "word") add({ letters });
  assert.equal(together.OnEnd_CheckLock(), false);
  add({ step: "bold" });
  together.OnCallback_AskLock({ error: true });
  assert.deepEqual(left(), ["word"]);
  assert.equal(document.Document_Undo, Document_Undo);
});

test("a refused step that changed nothing takes nothing back", () => {
  const { together, add, left } = setUp();
  for (const letters of "word") add({ letters });
  together.OnEnd_CheckLock();
  together.OnCallback_AskLock({ error: true });
  assert.deepEqual(left(), ["word"]);
});

test("a step that is allowed stays", () => {
  const { together, add, left } = setUp();
  together.OnEnd_CheckLock();
  add({ step: "bold" });
  together.OnCallback_AskLock({ lock: true });
  assert.deepEqual(left(), ["bold"]);
});
