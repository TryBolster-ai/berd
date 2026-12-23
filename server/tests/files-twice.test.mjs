import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

/* A browser that heard no answer sends the same thing again, and the server may be
   another one by then. It is there once, whole. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(async () => {
  await clearFiles(hq.db);
  await hq.db.exec("DELETE FROM hq_file_comments");
  await hq.db.exec("DELETE FROM hq_file_notices");
});

const done = async (method, path, as, body) => {
  const res = await hq.call(method, `/files${path}`, { as, body });
  assert.equal(res.status, 200, `${method} ${path}: ${JSON.stringify(res)}`);
  return res.body;
};
const make = async (as, input) =>
  (await done("POST", "", as, { access: "public", ...input })).file.id;

test("rows are copied once, with everything that is in their pages", async () => {
  const id = await make("ana", { kind: "database", title: "Jobs" });
  const { files } = await done("POST", `/${id}/database/rows`, "ana", {
    rows: [{ title: "Roof" }, { title: "Shed" }],
  });
  const [roof, shed] = files.map((f) => f.id);
  await make("ana", { kind: "page", title: "Plan", parentId: roof });
  await make("ana", { kind: "page", title: "Costs", parentId: roof });
  // Below the addresses, where nothing remembers what was asked for before.
  const copy = () =>
    hq.server.files.databases.duplicateRows(
      "ana",
      id,
      [roof, shed],
      "ana:copy-1",
    );
  const inside = async (parentId) =>
    (await done("GET", "", "ana")).files
      .filter((f) => f.parentId === parentId)
      .map((f) => f.title)
      .sort();

  const made = await copy();
  assert.equal(new Set([roof, shed, ...made]).size, 4);
  assert.deepEqual(await copy(), made);
  assert.deepEqual(await inside(id), ["Roof", "Roof", "Shed", "Shed"]);
  assert.deepEqual(await inside(made[0]), ["Costs", "Plan"]);

  // It died after the first one: what is missing is made, and nothing else.
  const [plan] = await hq.db.queryAll(
    "SELECT id FROM hq_files WHERE parent_id = ? AND title = 'Plan'",
    [made[0]],
  );
  for (const gone of [plan.id, made[1]]) {
    await done("POST", `/${gone}/trash`, "ana");
    await done("DELETE", `/${gone}`, "ana");
  }
  assert.deepEqual(await copy(), made);
  assert.deepEqual(await inside(id), ["Roof", "Roof", "Shed", "Shed"]);
  assert.deepEqual(await inside(made[0]), ["Costs", "Plan"]);
  // Other people and other requests have ids of their own.
  const others = await hq.server.files.databases.duplicateRows(
    "ben",
    id,
    [roof],
    "ben:copy-1",
  );
  assert.ok(!made.includes(others[0]));
});

test("a comment is there once, and everyone hears of it once", async () => {
  const id = await make("ana", { kind: "page", title: "Plan" });
  const say = { text: "Look @ana", key: "say-1" };
  const first = await done("POST", `/${id}/comments`, "ben", say);
  assert.deepEqual(await done("POST", `/${id}/comments`, "ben", say), first);
  const answer = { text: "Fine", threadId: first.id, key: "say-2" };
  const second = await done("POST", `/${id}/comments`, "ana", answer);
  // Someone settles it in between, which the same answer does not undo.
  await done("PATCH", `/${id}/comments/${first.id}`, "ben", { resolved: true });
  assert.deepEqual(
    await done("POST", `/${id}/comments`, "ana", answer),
    second,
  );

  const { comments } = await done("GET", `/${id}/comments`, "ana");
  assert.deepEqual(
    comments.map((c) => [c.authorId, c.body]),
    [
      ["ben", "Look @ana"],
      ["ana", "Fine"],
    ],
  );
  assert.ok(comments[0].resolvedAt);
  for (const [who, kind] of [
    ["ana", "mention"],
    ["ben", "comment"],
  ]) {
    const { notices } = await done("GET", "/inbox", who);
    assert.deepEqual(
      notices.map((n) => n.kind),
      [kind],
      who,
    );
  }
  // The same words again, meant to be there twice, and the same key of someone else.
  await done("POST", `/${id}/comments`, "ben", { ...say, key: "say-3" });
  await done("POST", `/${id}/comments`, "ana", { ...say, text: "Mine" });
  const all = (await done("GET", `/${id}/comments`, "ana")).comments;
  assert.equal(all.length, 4);
});
