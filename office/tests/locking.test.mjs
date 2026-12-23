import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createLocking } from "../src/editor/locking.js";

const setUp = (now) => {
  const did = [];
  const { set: setLocked, isNew } = createLocking({
    isTyping: () => now.typing,
    isAsking: () => now.asking,
    isHolding: () => now.holding,
    closeCell() {
      now.typing = false;
      did.push("close");
    },
    restrict: (on) => did.push(on ? "lock" : "free"),
  });
  return { did, setLocked, isNew };
};

test("a lock keeps what is typed in a cell", () => {
  const { did, setLocked } = setUp({ typing: true });
  setLocked(true);
  assert.deepEqual(did, ["close", "lock"]);
});

test("a lock waits until it is known whose cell it is, and for keys that wait", async () => {
  const now = { typing: true, asking: true, holding: true };
  const { did, setLocked } = setUp(now);
  setLocked(true);
  await wait(30);
  assert.deepEqual(did, []);
  now.asking = false;
  await wait(30);
  assert.deepEqual(did, ["close"]);
  now.holding = false;
  await wait(30);
  assert.deepEqual(did, ["close", "lock"]);
});

test("a lock that was lifted closes no cell any more", async () => {
  const now = { typing: true, asking: true };
  const { did, setLocked } = setUp(now);
  setLocked(true);
  setLocked(true);
  setLocked(false);
  now.asking = false;
  await wait(40);
  assert.deepEqual(did, ["free"]);
  assert.equal(now.typing, true);
});

test("what is typed right after the lock waits for a moment, in case it is short", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const { setLocked, isNew } = setUp({});
  assert.equal(isNew(), false);
  setLocked(true);
  t.mock.timers.tick(900);
  setLocked(true);
  assert.equal(isNew(), true);
  t.mock.timers.tick(200);
  assert.equal(isNew(), false);
  setLocked(false);
  setLocked(true);
  assert.equal(isNew(), true);
  setLocked(false);
  assert.equal(isNew(), false);
});
