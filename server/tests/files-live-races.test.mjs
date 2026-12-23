import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { createFiles } from "../files/index.mjs";
import { createLive } from "../files/live.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* Two things that happen to one open file at the same moment. Whatever comes first,
   nothing newer may be lost under something older. */

let hq;
let files;
/** What is stored, and what waits before it is: by the text in it. */
const stored = new Map();
const held = new Map();
before(async () => {
  hq = await startServer();
  let count = 0;
  files = createFiles({
    db: hq.db,
    blobs: {
      async putBlob({ contentBuffer }) {
        await held.get(contentBuffer.toString("latin1"))?.promise;
        const id = `blob${++count}`;
        stored.set(id, contentBuffer);
        return { id };
      },
      getBlob: async (id) => stored.has(id) && { data: stored.get(id) },
      deleteBlob: async (id) => stored.delete(id),
    },
    broadcast: () => {},
    admins: async () => () => false,
    git: { commit: () => ({ commitHash: "abc" }), remove: () => {} },
  });
});
after(async () => {
  await files.stop();
  await hq.close();
});
beforeEach(() => clearFiles(hq.db));

const docx = (text) =>
  Buffer.from(
    zipSync(
      { "word/document.xml": strToU8(`<w:document>${text}</w:document>`) },
      { mtime: new Date("2026-01-01T12:00:00") },
    ),
  );
const make = () =>
  files.content.upload("ana", { name: "Plan.docx" }, docx("Start"));
const holds = async (id, text) =>
  assert.equal(
    (await files.content.read("ana", id)).data.toString("latin1"),
    docx(text).toString("latin1"),
  );

/** A tab with the file open, without a browser. */
async function join(id, userId) {
  const { live } = files;
  const { session } = await live.open(userId, id, { clientId: userId });
  await live.putBase(userId, id, { session }, Buffer.from("base"));
  let n = 0;
  return {
    session,
    async type(text, seen) {
      const at = { clientId: userId, session };
      const { seq } = await live.send(userId, id, {
        ...at,
        n: ++n,
        kind: "changes",
        seen,
        done: true,
        body: { text },
      });
      return seq;
    },
    save: (text, seq) =>
      files.content.saveLive(userId, id, docx(text), {
        clientId: userId,
        session,
        seq,
      }),
  };
}

/** Makes storing these bytes wait until the function it returns is called. */
function holdBack(text) {
  const wait = Promise.withResolvers();
  held.set(docx(text).toString("latin1"), wait);
  return wait.resolve;
}

test("a slow save does not go over a newer one", async () => {
  const id = await make();
  const ana = await join(id, "ana");
  const ben = await join(id, "ben");
  const one = await ana.type("one", 0);
  const letGo = holdBack("one");
  const slow = ana.save("one", one);
  const two = await ben.type("two", one);
  await ben.save("one two", two);
  letGo();
  await slow;
  await holds(id, "one two");
});

test("a save of what was there before does not go over a new file", async () => {
  const id = await make();
  const ana = await join(id, "ana");
  const one = await ana.type("one", 0);
  await ana.save("one", one);
  const two = await ana.type("two", one);
  const letGo = holdBack("one two");
  const late = ana.save("one two", two);
  late.catch(() => {});
  const { rev } = await files.tree.get("ben", id);
  const { live } = files;
  // As when nobody answers in time.
  const { settle } = live;
  live.settle = async () => {};
  await files.content.save("ben", id, docx("New"), { rev });
  live.settle = settle;
  letGo();
  await assert.rejects(late, /replaced/);
  await holds(id, "New");
});

test("a list that could not take something goes on afterwards", async () => {
  const id = await make();
  const ana = await join(id, "ana");
  const one = await ana.type("one", 0);
  // Another server added something, as in the minutes in which a release is changed.
  await hq.db.exec(
    "INSERT INTO hq_live_log (file_id, seq, kind, client_id, user_id, body_json, created_at) VALUES (?, ?, 'lock', 'ana', 'ana', 'null', ?)",
    [id, one + 1, new Date().toISOString()],
  );
  await assert.rejects(ana.type("two", one));
  assert.equal(await ana.type("two", one), one + 2);
});

test("nobody waits for somebody who left in the middle of a large change", async () => {
  const id = await make();
  const ben = await join(id, "ben");
  const ana = await join(id, "ana");
  const { live } = files;
  const at = { clientId: "ben", session: ben.session };
  const { seq } = await live.send("ben", id, {
    ...at,
    n: 1,
    kind: "changes",
    seen: 0,
    done: false,
    body: { text: "half" },
  });
  const asks = { clientId: "ana", session: ana.session, seen: seq };
  const before = await live.mayWrite("ana", id, asks);
  assert.equal(before.granted, false);
  await live.left(id, "ben");
  const after = await live.mayWrite("ana", id, asks);
  assert.equal(after.granted, true);
});

/** Ana and Ben in one file, with a clock that only goes on when it is told to. */
async function twoWriting() {
  const id = await make();
  let now = 0;
  const { lookup, presence } = files;
  const live = createLive({
    db: hq.db,
    blobs: null,
    lookup,
    presence,
    clock: () => now,
  });
  const tab = async (userId) => {
    const { session } = await live.open(userId, id, { clientId: userId });
    const at = { clientId: userId, session };
    let n = 0;
    return {
      mayWrite: async (seen) =>
        (await live.mayWrite(userId, id, { ...at, seen })).granted,
      still: () => live.stillWriting(userId, id, at),
      send: async (seen, done) =>
        (
          await live.send(userId, id, {
            ...at,
            n: ++n,
            kind: "changes",
            seen,
            done,
            body: {},
          })
        ).seq,
    };
  };
  return {
    ana: await tab("ana"),
    ben: await tab("ben"),
    lookup,
    /** Seconds that go by. */
    later: (seconds) => {
      now += seconds * 1000;
    },
    stop: () => live.stop(),
  };
}

test("nobody waits long for a computer that stopped in the middle of a change", async () => {
  const { ana, ben, later, stop } = await twoWriting();
  assert.equal(await ben.mayWrite(0), true);
  const half = await ben.send(0, false);
  assert.equal(await ana.mayWrite(half), false);
  later(10);
  assert.equal(await ana.mayWrite(half), true);
  const seq = await ana.send(half, true);
  // It wakes up and sends the rest, which counts from what is no longer so.
  await assert.rejects(ben.send(0, true), { statusCode: 410 });
  assert.equal(await ben.mayWrite(half), false);
  assert.equal(await ben.mayWrite(seq), true);
  await stop();
});

test("whoever stopped for a while goes on when nobody else wrote", async () => {
  const { ana, ben, later, stop } = await twoWriting();
  await ben.mayWrite(0);
  const half = await ben.send(0, false);
  later(25);
  const seq = await ben.send(0, false);
  assert.equal(seq, half + 1);
  assert.equal(await ana.mayWrite(seq), false, "it is Ben's turn again");
  await stop();
});

test("a slow connection keeps the turn for as long as a change is on its way", async () => {
  const { ana, ben, later, stop } = await twoWriting();
  await ben.mayWrite(0);
  for (let i = 0; i < 40; i++) {
    later(3);
    await ben.still();
    assert.equal(await ana.mayWrite(0), false);
  }
  const seq = await ben.send(0, true);
  // One that was late says so after the last part. Ben does not have the turn any more.
  await ben.still();
  assert.equal(await ana.mayWrite(seq), true);
  await stop();
});

test("nobody loses the turn while the database does not answer", async () => {
  const { ana, ben, lookup, later, stop } = await twoWriting();
  await ben.mayWrite(0);
  later(1);
  const { open } = lookup;
  const answers = Promise.withResolvers();
  lookup.open = async (...args) => {
    await answers.promise;
    return open(...args);
  };
  const asked = ana.mayWrite(0);
  const sent = ben.send(0, true);
  later(20);
  answers.resolve();
  lookup.open = open;
  assert.equal(await asked, false);
  await sent;
  await stop();
});
