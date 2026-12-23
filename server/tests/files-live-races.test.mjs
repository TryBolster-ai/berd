import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { createFiles } from "../files/index.mjs";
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
