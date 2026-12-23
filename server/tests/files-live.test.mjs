import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { createLive } from "../files/live.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

/** The same bytes for the same text, also when a second goes by in between. */
const docx = (text) =>
  Buffer.from(
    zipSync(
      {
        "word/document.xml": strToU8(
          `<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
        ),
      },
      { mtime: new Date("2026-01-01T12:00:00") },
    ),
  );
const request = async (method, route, as, data) => {
  const raw = data instanceof Uint8Array;
  const res = await fetch(`${hq.base}/files${route}`, {
    method,
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
    body: raw ? data : data && JSON.stringify(data),
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  let body = bytes;
  try {
    body = JSON.parse(bytes.toString());
  } catch {}
  return { status: res.status, body };
};
const ok = async (...args) => {
  const { status, body } = await request(...args);
  assert.equal(status, 200, `${args[0]} ${args[1]}: ${body?.error}`);
  return body;
};

const make = async (as = "ana", access) => {
  const { file } = await ok(
    "POST",
    `/upload?name=Plan.docx${access ? `&access=${access}` : ""}`,
    as,
    docx("Start"),
  );
  return file.id;
};
/** One tab with the file open. */
async function tab(as, id, name = as) {
  const open = (more = {}) =>
    ok("POST", `/${id}/live`, as, { clientId: name, ...more });
  const first = await open();
  let n = 0;
  const query = `session=${first.session}&clientId=${name}`;
  const self = {
    ...first,
    open,
    query,
    seen: Math.max(
      0,
      ...first.entries.filter((e) => e.kind === "changes").map((e) => e.seq),
    ),
    send: (kind, body, more = {}) =>
      request("POST", `/${id}/live/send`, as, {
        clientId: name,
        session: first.session,
        n: ++n,
        kind,
        seen: self.seen,
        body,
        ...more,
      }),
    mayWrite: async (seen = self.seen) =>
      (
        await ok("POST", `/${id}/live/may-write`, as, {
          clientId: name,
          session: first.session,
          seen,
        })
      ).granted,
    done: () =>
      ok("POST", `/${id}/live/done-writing`, as, {
        clientId: name,
        session: first.session,
      }),
    async type(text) {
      assert.equal(await self.mayWrite(), true);
      const res = await self.send("changes", { text });
      assert.equal(res.status, 200, res.body.error);
      self.seen = res.body.seq;
      await self.done();
      return res.body.seq;
    },
    putBase: (text) =>
      ok("PUT", `/${id}/live/base?${query}`, as, Buffer.from(text)),
    file: (text, seq) =>
      request("PUT", `/${id}/live/file?${query}&seq=${seq}`, as, docx(text)),
    leave: () =>
      ok("POST", `/${id}/presence`, as, { clientId: name, leaving: true }),
  };
  return self;
}
const changes = (entries) =>
  entries.filter((e) => e.kind === "changes").map((e) => e.body.text);

test("everyone starts from the same bytes and gets the same list", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  assert.equal(ana.base, "make");
  assert.equal((await tab("ben", id)).base, "wait");
  assert.deepEqual(await ana.putBase("first"), { taken: true });
  assert.deepEqual(await ana.putBase("second"), { taken: false });
  await ana.type("one");
  const ben = await tab("ben", id);
  assert.equal(ben.base, "ready");
  assert.notEqual(ben.index, ana.index);
  assert.equal(
    (await ok("GET", `/${id}/live/base?${ben.query}`, "ben")).toString(),
    "first",
  );
  assert.deepEqual(changes(ben.entries), ["one"]);
});

test("one writes at a time, and only with all changes on screen", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  const ben = await tab("ben", id);
  assert.equal(await ana.mayWrite(), true);
  assert.equal(await ben.mayWrite(), false);
  const { body } = await ana.send("changes", { text: "one" });
  ana.seen = body.seq;
  await ana.done();
  assert.equal(await ben.mayWrite(), false, "ben has not seen it yet");
  assert.equal((await ben.send("changes", { text: "two" })).status, 410);
  ben.seen = body.seq;
  await ben.type("two");
  const { entries } = await ana.open({ session: ana.session, after: body.seq });
  assert.deepEqual(changes(entries), ["two"]);
});

test("whoever says that nothing more is coming lets the next one write", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  const ben = await tab("ben", id);
  assert.equal(await ana.mayWrite(), true);
  const first = await ana.send("changes", { text: "one" });
  ana.seen = first.body.seq;
  assert.equal(await ben.mayWrite(first.body.seq), false);
  const { body } = await ana.send("changes", { text: "two" }, { done: true });
  assert.equal(await ben.mayWrite(body.seq), true);
});

test("a tab that starts over gets a number nobody had", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  const ben = await tab("ben", id);
  const back = await ana.open({ session: ana.session, after: 0 });
  assert.equal(back.index, ana.index, "the same tab after a lost connection");
  const reloaded = await ana.open();
  assert.ok(reloaded.index > Math.max(ana.index, ben.index));
});

test("something sent twice counts once", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  await ana.send("changes", { text: "one" }, { n: 1 });
  await ana.send("changes", { text: "one" }, { n: 1 });
  assert.deepEqual(changes((await tab("ben", id)).entries), ["one"]);
});

test("a server that starts again goes on where the last one stopped", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  await ana.putBase("base");
  await ana.type("one");
  const { lookup, presence } = hq.server.files;
  const next = createLive({ db: hq.db, blobs: null, lookup, presence });
  const again = await next.open("ana", id, {
    clientId: "ana",
    session: ana.session,
    after: ana.seen,
  });
  assert.equal(again.session, ana.session);
  assert.equal(again.base, "ready");
  assert.equal(again.index, ana.index);
  assert.deepEqual(again.entries, []);
  const { seq } = await next.send("ana", id, {
    clientId: "ana",
    session: ana.session,
    n: 2,
    kind: "changes",
    seen: ana.seen,
    body: { text: "two" },
  });
  assert.equal(seq, ana.seen + 1);
  await next.stop();
});

test("the file is saved with everyone who typed", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  const ben = await tab("ben", id);
  await ana.putBase("base");
  ben.seen = await ana.type("one");
  const seq = await ben.type("two");
  const events = await hq.listen("ben");
  assert.equal((await ana.file("Both", seq)).status, 200);
  assert.match(await events.stop(), new RegExp(`"saved":${seq}`));
  const back = await ben.open({ session: ben.session, after: seq });
  assert.equal(back.saved, seq);
  const { versions } = await ok("GET", `/${id}/history`, "ana");
  assert.deepEqual(versions[0].authors, ["ana", "ben"]);
});

test("whoever comes after everyone has left starts from the file", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  await ana.putBase("base");
  await ana.file("One", await ana.type("one"));
  await ana.leave();
  const later = await tab("ben", id);
  assert.notEqual(later.session, ana.session);
  assert.deepEqual(changes(later.entries), []);
});

test("whoever was cut off for hours comes back to the same list", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  await ana.putBase("base");
  const seq = await ana.type("one");
  await ana.file("One", seq);
  await ana.leave();
  const back = await ana.open({ session: ana.session, after: seq });
  assert.equal(back.session, ana.session);
  assert.equal(back.index, ana.index);
});

test("a list nobody comes back to is thrown away after a day", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  await ana.putBase("base");
  await ana.file("One", await ana.type("one"));
  await ana.leave();
  const { live, lookup, presence } = hq.server.files;
  // A tab that leaves gets its answer before that is written down. On a slow database
  // the look below came first, and found a list that somebody still had open.
  await live.stop();
  const lists = () => hq.db.queryAll("SELECT id FROM hq_live_sessions");
  const lookIn = async (hours) => {
    const clock = () => Date.now() + hours * 3_600_000;
    const blobs = { deleteBlob: async () => {} };
    const later = createLive({ db: hq.db, blobs, lookup, presence, clock });
    await later.look();
    await later.stop();
  };
  await lookIn(20);
  assert.equal((await lists()).length, 1);
  await lookIn(25);
  assert.deepEqual(await lists(), []);
});

test("what nobody saved is there for the next one, who is asked to save it", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  await ana.putBase("base");
  await ana.type("one");
  await ana.leave();
  const events = await hq.listen("ben");
  const ben = await tab("ben", id);
  assert.equal(ben.session, ana.session);
  assert.deepEqual(changes(ben.entries), ["one"]);
  const settled = hq.server.files.live.settle(id);
  const asked = await events.stop();
  assert.match(asked, /"save":"ben"/);
  await ben.file("Saved", ben.seen);
  await settled;
});

test("reading a file waits for what is being typed", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  await ana.putBase("base");
  const seq = await ana.type("one");
  const reading = ok("GET", `/${id}/content`, "ben");
  await new Promise((r) => setTimeout(r, 50));
  await ana.file("Typed", seq);
  assert.deepEqual(await reading, docx("Typed"));
});

test("so does reading a PDF that people write in together", async () => {
  const { file } = await ok(
    "POST",
    "/upload?name=Plan.pdf&access=public",
    "ana",
    Buffer.from("%PDF-1.4 first"),
  );
  const ana = await tab("ana", file.id);
  await ana.putBase("base");
  const seq = await ana.type("one");
  const reading = ok("GET", `/${file.id}/content`, "ben");
  await new Promise((r) => setTimeout(r, 50));
  await ana.file("Noted", seq);
  assert.deepEqual(await reading, docx("Noted"));
});

test("putting another version back ends it for everyone", async () => {
  const id = await make();
  const first = (await ok("GET", `/${id}/history`, "ana")).versions[0];
  const ana = await tab("ana", id);
  await ana.putBase("base");
  await ana.file("Typed", await ana.type("one"));
  const events = await hq.listen("ana");
  await ok("POST", `/${id}/history/${first.id}/restore`, "ana");
  assert.match(await events.stop(), /"over":true/);
  assert.equal((await ana.send("changes", { text: "x" })).status, 410);
  assert.deepEqual(await ok("GET", `/${id}/content`, "ana"), docx("Start"));
});

test("someone who may only look gets the changes and can send nothing", async () => {
  const id = await make("ana", "private");
  await ok("POST", `/${id}/people`, "ana", { people: { ben: "viewer" } });
  const ben = await tab("ben", id);
  assert.equal(ben.base, "alone");
  assert.equal(ben.canEdit, false);
  for (const [method, route] of [
    ["PUT", `base?${ben.query}`],
    ["PUT", `media?${ben.query}&name=a.png`],
    ["PUT", `file?${ben.query}&seq=1`],
  ])
    assert.equal(
      (await request(method, `/${id}/live/${route}`, "ben", docx("x"))).status,
      403,
    );
  assert.equal((await ben.send("changes", { text: "x" })).status, 403);
  const ana = await tab("ana", id);
  assert.equal(ana.base, "make");
  await ana.putBase("base");
  await ana.type("one");
  const { base, entries } = await ben.open();
  assert.equal(base, "ready");
  assert.deepEqual(changes(entries), ["one"]);
});

test("nobody without access gets anything", async () => {
  const id = await make("ana", "private");
  const ana = await tab("ana", id);
  await ana.putBase("base");
  for (const [method, route] of [
    ["POST", ""],
    ["GET", `/base?${ana.query}`],
    ["GET", `/media?${ana.query}&name=a.png`],
  ])
    assert.equal(
      (
        await request(
          method,
          `/${id}/live${route}`,
          "ben",
          method === "POST" ? { clientId: "x" } : undefined,
        )
      ).status,
      404,
    );
});

test("a tab cannot be used by someone else", async () => {
  const id = await make();
  const ana = await tab("ana", id);
  const stolen = await request("POST", `/${id}/live/send`, "ben", {
    clientId: "ana",
    session: ana.session,
    n: 1,
    kind: "changes",
    seen: 0,
    body: {},
  });
  assert.equal(stolen.status, 409);
});

test("an old office file becomes a new one beside it, for the same people", async () => {
  // Ben is no admin, and it is in no folder.
  const { file } = await ok(
    "POST",
    "/upload?name=Old.doc&access=private",
    "ben",
    Buffer.from("old"),
  );
  const made = (await ok("POST", `/${file.id}/convert`, "ben", docx("New")))
    .file;
  assert.equal(made.title, "Old");
  assert.equal(made.ext, "docx");
  assert.equal(made.access, "private");
  assert.equal((await ok("GET", `/${file.id}`, "ben")).file.ext, "doc");
});
