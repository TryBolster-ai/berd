import assert from "node:assert/strict";
import { test } from "node:test";
import { holdKeys } from "../src/editor/heldKeys.js";

/** An editor that drops keys while it is busy, and somebody who types. */
function editor(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const got = [];
  let isBusy = false;
  let refused = "";
  const listeners = {};
  const target = {
    id: "area_id",
    dispatchEvent: ({ key }) => got.push(key),
  };
  const grid = {
    id: "ws-canvas-graphic-overlay",
    dispatchEvent: ({ type, clientX }) => got.push(`${type} ${clientX}`),
  };
  const frame = {
    addEventListener: (type, listen) => {
      listeners[type] = listen;
    },
    KeyboardEvent: class {
      constructor(_, { key }) {
        this.key = key;
      }
    },
    PointerEvent: class {
      constructor(type, { clientX }) {
        Object.assign(this, { type, clientX });
      }
    },
  };
  const core = {
    asc_enterText: ([code]) => got.push(String.fromCodePoint(code)),
  };
  const keys = holdKeys({
    core,
    frame,
    mustWait: () => isBusy,
    isRefused: ({ key }) => refused.includes(key),
  });
  /** @returns whether the browser goes on with it */
  const happen = (event) => {
    let isLeft = true;
    const stop = () => {
      isLeft = false;
    };
    listeners[event.type]({
      isTrusted: true,
      preventDefault: stop,
      stopImmediatePropagation: stop,
      ...event,
    });
    return isLeft;
  };
  /** The same for a key. */
  const press = (key, more = {}) => {
    const isLeft = happen({
      type: "keydown",
      key,
      target,
      isComposing: false,
      ...more,
    });
    if (isLeft) got.push(key);
    return isLeft;
  };
  /** The same for each half of a click on the cells. */
  const click = (clientX, more = {}) =>
    ["pointerdown", "pointerup"].map((type) =>
      happen({ type, clientX, button: 0, target: grid, ...more }),
    );
  return {
    keys,
    got,
    press,
    click,
    setBusy: (on) => {
      isBusy = on;
    },
    refuse: (keys) => {
      refused = keys;
    },
    later: () => t.mock.timers.tick(20),
  };
}

test("keys that the editor would drop come a moment later, in their order", (t) => {
  const { got, press, setBusy, later } = editor(t);
  press("a");
  setBusy(true);
  for (const key of ["b", "Enter", "ü"]) press(key);
  later();
  assert.deepEqual(got, ["a"]);
  setBusy(false);
  // Not before the ones that wait.
  press("d");
  assert.deepEqual(got, ["a"]);
  later();
  assert.deepEqual(got, ["a", "b", "Enter", "ü", "d"]);
  assert.equal(press("e"), true);
});

test("a click on another cell waits for its turn, so what is typed next goes there", (t) => {
  const { got, press, click, setBusy, later } = editor(t);
  assert.deepEqual(click(1), [true, true]);
  setBusy(true);
  for (const key of ["5", "Tab"]) press(key);
  assert.deepEqual(click(70), [false, false]);
  press("7");
  later();
  assert.deepEqual(got, []);
  setBusy(false);
  later();
  assert.deepEqual(got, ["5", "Tab", "pointerdown 70", "pointerup 70", "7"]);
});

test("a click waits by itself too, but not outside the cells or with another button", (t) => {
  const { got, click, setBusy, later } = editor(t);
  setBusy(true);
  assert.deepEqual(click(1, { target: { id: "a-tab" } }), [true, true]);
  assert.deepEqual(click(2, { button: 2 }), [true, true]);
  assert.deepEqual(click(3, { pointerType: "touch" }), [true, true]);
  assert.deepEqual(click(4), [false, false]);
  setBusy(false);
  later();
  assert.deepEqual(got, ["pointerdown 4", "pointerup 4"]);
});

test("the rest of a refused word is not kept, whether it waited or not", (t) => {
  const { got, press, setBusy, refuse, later } = editor(t);
  setBusy(true);
  for (const key of ["x", "Enter", "a"]) press(key);
  refuse("xy");
  setBusy(false);
  later();
  assert.deepEqual(got, ["Enter", "a"]);
  assert.equal(press("y"), false);
  later();
  assert.deepEqual(got, ["Enter", "a"]);
});

test("copying, other fields and words still being put together are left alone", (t) => {
  const { press, setBusy } = editor(t);
  setBusy(true);
  assert.equal(press("c", { metaKey: true }), true);
  assert.equal(press("v", { ctrlKey: true }), true);
  assert.equal(press("b", { metaKey: true }), false);
  assert.equal(press("a", { isComposing: true }), true);
  assert.equal(press("a", { target: { id: "a-field" } }), true);
  assert.equal(press("Shift"), true);
});

test("what waits is typed at once when the file is about to be closed", (t) => {
  const { keys, got, press, setBusy } = editor(t);
  setBusy(true);
  for (const key of ["Enter", "5", "Enter"]) press(key);
  assert.deepEqual(got, []);
  assert.equal(keys.isHolding(), true);
  assert.equal(keys.first().key, "Enter");
  keys.letGo();
  assert.deepEqual(got, ["Enter", "5", "Enter"]);
  assert.equal(keys.isHolding(), false);
  assert.equal(keys.first(), null);
});
