import assert from "node:assert/strict";
import { test } from "node:test";
import { noticeStop } from "../src/editor/stopping.js";

const A_MINUTE = 61_000;

function editor(t) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const now = { first: null, stops: 0, isUnreached: null, report: null };
  const core = {
    asc_setViewMode() {},
    asc_registerCallback(_name, report) {
      now.report = report;
    },
  };
  const frame = {
    document: { body: { classList: { add() {} } } },
    Asc: { c_oAscError: { ID: { LoadingFontError: -26 } } },
  };
  noticeStop({
    core,
    frame,
    firstWaiting: () => now.first,
    onStopped({ isUnreached }) {
      now.stops++;
      now.isUnreached = isUnreached;
    },
  });
  return { now, core, wait: (ms) => t.mock.timers.tick(ms) };
}

test("an editor in which a key waits for a minute has stopped", (t) => {
  const { now, wait } = editor(t);
  now.first = { key: "a" };
  wait(A_MINUTE / 2);
  assert.equal(now.stops, 0);
  wait(A_MINUTE);
  assert.equal(now.stops, 1);
  wait(A_MINUTE * 3);
  assert.equal(now.stops, 1);
});

test("keys that get their turn are no reason, and neither is a time without any", (t) => {
  const { now, wait } = editor(t);
  for (let i = 0; i < 10; i++) {
    now.first = { key: "a" };
    wait(A_MINUTE / 2);
  }
  now.first = null;
  wait(1000);
  now.first = { key: "b" };
  wait(A_MINUTE / 2);
  assert.equal(now.stops, 0);
});

test("an editor that only lets people look any more has stopped", (t) => {
  const { now, core } = editor(t);
  core.asc_setViewMode(false);
  assert.equal(now.stops, 0);
  core.asc_setViewMode(true);
  core.asc_setViewMode(true);
  assert.equal(now.stops, 1);
  assert.equal(now.isUnreached, false);
});

test("a font that does not come stops it too, and that is not because of the file", (t) => {
  const { now } = editor(t);
  now.report(-1);
  assert.equal(now.stops, 0);
  now.report(-26);
  assert.equal(now.stops, 1);
  assert.equal(now.isUnreached, true);
});
