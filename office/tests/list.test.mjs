import assert from "node:assert/strict";
import { test } from "node:test";
import { createBridge } from "../src/list/bridge.js";
import { createLocks } from "../src/list/locks.js";
import { createMembers } from "../src/list/members.js";

/* The part that plays the editor's server. The list is kept here by hand, as HQ's server
   would keep it: every tab gets the same entries in the same order. */

const ME = "tab-1";
const YOU = "tab-2";
const join = (seq, clientId, canEdit = true) => ({
  seq,
  kind: "join",
  clientId,
  userId: `user-${clientId}`,
  name: clientId,
  color: "#084bff",
  at: 1000,
  body: { index: seq, canEdit },
});
const cell = (guid, c, r) => ({
  sheetId: "1",
  type: 1,
  subType: null,
  guid,
  rangeOrObjectId: { c1: c, r1: r, c2: c, r2: r },
});

/** One tab with an editor that writes down what it is told. */
function tab(kind = "sheet", { granted = true } = {}) {
  const toHq = [];
  const toEditor = [];
  let behind = 0;
  const bridge = createBridge({
    kind,
    me: ME,
    hq: {
      ask: async () => granted,
      tell: (say, what) => toHq.push({ say, ...what }),
    },
    onBehind: () => behind++,
    onCursor() {},
  });
  bridge.entry(join(1, ME));
  bridge.attach((message) => toEditor.push(message));
  let seq = 1;
  return {
    bridge,
    toHq,
    toEditor,
    told: (type) => toEditor.filter((m) => m.type === type),
    isBehind: () => behind > 0,
    /** Something new in the list. */
    entry(kindOfEntry, clientId, body, more) {
      seq++;
      const entry =
        kindOfEntry === "join"
          ? join(seq, clientId)
          : { seq, kind: kindOfEntry, clientId, at: 2000, body, ...more };
      bridge.entry(entry);
      return seq;
    },
  };
}
const changes = (texts, more = {}) => ({
  changes: texts,
  start: true,
  end: true,
  cut: null,
  locks: true,
  sheet: null,
  settled: null,
  ...more,
});
const texts = (bridge) => bridge.changes().map((c) => JSON.parse(c.change));

test("the first one in a cell gets it, and the other hears so at once", () => {
  const { bridge, entry, told } = tab();
  entry("join", YOU);
  entry("lock", YOU, { blocks: [cell("yours", 2, 2)] });
  bridge.fromEditor({ type: "getLock", block: [cell("mine", 2, 2)] });
  entry("lock", ME, { blocks: [cell("mine", 2, 2)] });
  // The editor only listens for the name it asked with.
  const { locks } = told("getLock").at(-1);
  assert.equal(locks.mine.user, locks.yours.user);
  assert.match(locks.mine.user, /tab-2/);

  entry("release", YOU, { locks: true, cut: null, settled: null });
  const free = told("releaseLock")
    .at(-1)
    .locks.map((l) => l.block.guid);
  assert.deepEqual(free.sort(), ["mine", "yours"]);
});

test("a request for several places is granted as a whole or not at all", () => {
  const locks = createLocks("sheet");
  assert.equal(locks.take("ana", [cell("a", 1, 1)], 0), null);
  assert.equal(locks.take("ben", [cell("b", 5, 5), cell("c", 1, 1)], 0), "ana");
  assert.equal(locks.take("cleo", [cell("d", 5, 5)], 0), null);
  assert.deepEqual(Object.keys(locks.all()), ["a", "d"]);
});

test("somebody who gets a place later is not mixed up with whoever kept it from them", () => {
  const locks = createLocks("document");
  locks.take("ana", ["p2"], 0);
  locks.refuse("p1", "ana", 0);
  assert.equal(locks.take("cleo", ["p1"], 0), null);
  assert.equal(locks.all().p1.user, "cleo");
  assert.deepEqual(
    locks.release("ana", 0).map((l) => l.block),
    ["p2"],
  );
});

test("changes of others go to the editor, own ones are only confirmed", async () => {
  const { bridge, entry, told, toHq } = tab();
  entry("join", YOU);
  entry("changes", YOU, changes(["one", "two"]));
  assert.equal(told("saveChanges").at(-1).changesIndex, 2);
  bridge.fromEditor({
    type: "saveChanges",
    changes: JSON.stringify(["three"]),
    startSaveChanges: true,
    endSaveChanges: true,
    releaseLocks: true,
  });
  assert.equal(bridge.isSending(), true);
  const sent = toHq.find((m) => m.say === "send" && m.kind === "changes");
  entry("changes", ME, sent.body);
  assert.equal(bridge.isSending(), false);
  assert.equal(told("saveChanges").length, 1);
  assert.deepEqual(told("unSaveLock").at(-1).syncChangesIndex, 3);
  assert.deepEqual(texts(bridge), ["one", "two", "three"]);
});

test("the same changes are sent once, also when the editor asks again", () => {
  const { bridge, toHq } = tab();
  const save = {
    type: "saveChanges",
    changes: "[1]",
    startSaveChanges: true,
    endSaveChanges: true,
  };
  bridge.fromEditor(save);
  bridge.fromEditor({ ...save, reSave: true });
  assert.equal(toHq.filter((m) => m.kind === "changes").length, 1);
});

test("nobody writes who has not seen everything", async () => {
  const { bridge, entry, told } = tab();
  entry("changes", ME, changes(["one"]));
  await bridge.fromEditor({ type: "isSaveLock", syncChangesIndex: 0 });
  assert.equal(told("saveLock").at(-1).saveLock, true);
  await bridge.fromEditor({ type: "isSaveLock", syncChangesIndex: 1 });
  assert.equal(told("saveLock").at(-1).saveLock, false);
});

test("somebody alone can take back what was sent, and nobody else can", () => {
  const { bridge, entry, isBehind } = tab();
  entry("changes", ME, changes(["one", "two"]));
  entry("changes", ME, changes(["three"], { cut: 1 }));
  assert.deepEqual(texts(bridge), ["one", "three"]);

  const seq = entry("join", YOU);
  entry("release", ME, { settled: seq });
  entry("changes", YOU, changes(["four"]));
  // Sent before this tab knew of the other one.
  entry("changes", ME, changes(["five"], { cut: 0 }));
  assert.deepEqual(texts(bridge), ["one", "three", "four"]);
  assert.equal(isBehind(), true);
});

test("a newcomer waits until the one who was alone takes nothing back any more", () => {
  const members = createMembers();
  members.join(join(1, ME));
  members.join(join(2, YOU));
  assert.equal(members.isWaitingFor(YOU), true);
  // Said before it could know of the newcomer.
  members.settle(ME, 1);
  assert.equal(members.isWaitingFor(YOU), true);
  members.settle(ME, 2);
  assert.equal(members.isWaitingFor(YOU), false);
  members.leave(YOU);
  assert.equal(members.get(ME).mayCut, true);
});

test("a newcomer goes on without an answer after a while, and then all count the same", async () => {
  const toHq = [];
  const bridge = createBridge({
    kind: "sheet",
    me: ME,
    hq: { tell: (_say, what) => toHq.push(what) },
    onBehind() {},
    onCursor() {},
  });
  bridge.entry(join(1, YOU));
  bridge.entry(join(2, ME));
  const settled = bridge.settle(5);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const [{ kind, body }] = toHq;
  assert.deepEqual([kind, body], ["release", { begins: true }]);
  bridge.entry({ seq: 3, kind, clientId: ME, at: 2000, body });
  await settled;
  // The other one was asleep, and what they take back now counts for nobody.
  const late = changes(["late"], { cut: 0 });
  bridge.entry({
    seq: 4,
    kind: "changes",
    clientId: YOU,
    at: 3000,
    body: late,
  });
  assert.deepEqual(texts(bridge), []);
});

test("somebody who only looks does not end undo for whoever edits alone", () => {
  const members = createMembers();
  members.join(join(1, ME));
  members.join(join(2, YOU, false));
  assert.equal(members.get(ME).mayCut, true);
});
