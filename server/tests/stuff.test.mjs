import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";

/* "Stuff": the company's own folders in the sidebar. Ana is admin and in #secret, Ben
   is neither. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => hq.db.exec("DELETE FROM stuff_places"));

const places = async (as = "ana") =>
  (await hq.call("GET", "/stuff", { as })).body.places;
const ids = async (as) => (await places(as)).map((p) => p.id);
const place = (id, parentId = null, position = 1, as = "ana") =>
  hq.call("POST", "/stuff/places", {
    as,
    body: { moves: [{ id, parentId, position }] },
  });
const remove = (id, as = "ana") =>
  hq.call("DELETE", `/stuff/places/${encodeURIComponent(id)}`, { as });
const folder = async (title, parentId = null, position = 1) =>
  (
    await hq.call("POST", "/stuff/folders", {
      as: "ana",
      body: { title, parentId, position },
    })
  ).body.place.id;
const makeFile = async (as, more = {}) =>
  (
    await hq.call("POST", "/files", {
      as,
      body: { kind: "page", title: "Plan", ...more },
    })
  ).body.file.id;

test("everyone sees the same folders and what is in them", async () => {
  const marketing = await folder("  Marketing  ");
  const ads = await folder("Ads", marketing, 2);
  assert.equal((await place("channel:bugs", ads)).status, 200);
  await place("section:files", marketing, 1);
  const seen = await places("ben");
  assert.deepEqual(seen, await places("ana"));
  assert.deepEqual(
    seen.map(({ id, parentId, title }) => [id, parentId, title]).sort(),
    [
      ["channel:bugs", ads, ""],
      ["section:files", marketing, ""],
      [ads, marketing, "Ads"],
      [marketing, null, "Marketing"],
    ].sort(),
  );
});

test("only people who may change the sidebar can change it", async () => {
  const marketing = await folder("Marketing");
  for (const [method, path, body] of [
    ["POST", "/stuff/folders", { title: "Mine", position: 1 }],
    ["PATCH", `/stuff/folders/${marketing}`, { title: "Mine" }],
    ["DELETE", `/stuff/places/${marketing}`],
    ["POST", "/stuff/places", { moves: [{ id: "channel:bugs", position: 1 }] }],
  ])
    assert.equal(
      (await hq.call(method, path, { as: "ben", body })).status,
      403,
      path,
    );
  assert.deepEqual(await ids(), [marketing]);
});

test("a private channel is not named to who is not in it", async () => {
  const marketing = await folder("Marketing");
  await place("channel:secret", marketing, 2);
  assert.deepEqual(await ids("ana"), [marketing, "channel:secret"]);
  assert.deepEqual(await ids("ben"), [marketing]);

  // Someone who may arrange the sidebar cannot find it out by moving it either.
  await hq.db.exec(
    `UPDATE users SET permissions_json = '["sidebar"]' WHERE id = 'ben'`,
  );
  const answers = [];
  for (const id of ["channel:secret", "channel:nothing"]) {
    const [put, taken] = [
      await place(id, null, 1, "ben"),
      await remove(id, "ben"),
    ];
    answers.push([put.status, put.body, taken.status, taken.body]);
  }
  assert.deepEqual(answers[0], answers[1]);
  assert.equal(answers[0][0], 404);
  // It goes along when he deletes the folder it is in.
  assert.equal((await remove(marketing, "ben")).status, 200);
  assert.deepEqual(await ids("ana"), ["channel:secret"]);
  await hq.db.exec("UPDATE users SET permissions_json = NULL WHERE id = 'ben'");
});

test("a private file and a list in a private channel are not told either", async () => {
  const [mine, open] = [
    await makeFile("ana", { access: "private" }),
    await makeFile("ana"),
  ];
  const { list } = (
    await hq.call("POST", "/workflows/lists", {
      as: "ana",
      body: {
        name: "Leads",
        channelId: "secret",
        fields: [{ key: "name", label: "Name", type: "text" }],
      },
    })
  ).body;
  for (const id of [`file:${mine}`, `file:${open}`, `list:${list.id}`])
    assert.equal((await place(id)).status, 200, id);
  assert.equal((await ids("ana")).length, 3);
  assert.deepEqual(await ids("ben"), [`file:${open}`]);
});

test("a folder cannot go inside itself, however it is tried", async () => {
  const outer = await folder("Outer");
  const inner = await folder("Inner", outer);
  assert.equal((await place(outer, inner)).status, 400);
  assert.equal((await place(outer, outer)).status, 400);
  await place("section:files", inner);
  assert.equal((await place(outer, "section:files")).status, 400);
  // All or nothing.
  const both = await hq.call("POST", "/stuff/places", {
    as: "ana",
    body: {
      moves: [
        { id: "channel:bugs", parentId: outer, position: 1 },
        { id: outer, parentId: inner, position: 1 },
      ],
    },
  });
  assert.equal(both.status, 400);
  assert.equal((await ids()).includes("channel:bugs"), false);
});

test("changes at the same time put no folder in itself, and nothing in a deleted one", async () => {
  for (let round = 0; round < 8; round++) {
    const [a, b, c] = [await folder("A"), await folder("B"), await folder("C")];
    const both = await Promise.all([place(a, b), place(b, a)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);

    // The channel has no place yet, so there is nothing of it that could be held.
    await Promise.all([place("channel:bugs", c), remove(c)]);
    assert.ok(!(await places()).some((p) => p.id === c || p.parentId === c));
    await hq.db.exec("DELETE FROM stuff_places");
  }
});

test("deleting a folder leaves what was in it in its place", async () => {
  const [a, b] = [await folder("A", null, 1), await folder("B", null, 3)];
  const x = await folder("X", null, 2);
  await place("page:systems", x, 2);
  await place("channel:bugs", x, 1);
  await remove(x);
  assert.deepEqual(await ids(), [a, "channel:bugs", "page:systems", b]);
  assert.ok((await places()).every((p) => p.parentId === null));
});

test("a section that is put back keeps what people put in it", async () => {
  const clients = await folder("Clients", "section:channels");
  await place("section:channels", await folder("Work"));
  assert.equal((await remove("section:channels")).status, 200);
  const found = (await places()).find((p) => p.id === clients);
  assert.equal(found.parentId, "section:channels");
});

test("only what HQ knows can be put there, and only in folders", async () => {
  const marketing = await folder("Marketing");
  for (const id of ["", "channel", "script:x", "section:people", "folder:none"])
    assert.equal((await place(id)).status, 404, id);
  for (const parent of ["folder:none", "channel:bugs", "section:people"])
    assert.equal((await place("channel:bugs", parent)).status, 404, parent);
  assert.equal((await place("channel:bugs", marketing, "x")).status, 400);
  assert.equal((await place("channel:bugs", marketing, null)).status, 400);
  assert.deepEqual(await ids(), [marketing]);
});

test("everyone hears that it changed, and nothing about what", async () => {
  const ben = await hq.listen("ben");
  await place("channel:secret");
  const heard = await ben.stop();
  assert.match(heard, /event: stuff_changed\ndata: \{\}\n/);
  assert.doesNotMatch(heard, /secret/);
});

test("a new channel does not take the place of a deleted one", async () => {
  const change = (body) =>
    hq.call("POST", "/workspace/changes", {
      as: "ana",
      body: { change: { id: `stuff-${process.pid}-${body.op}`, ...body } },
    });
  await change({
    collection: "channels",
    key: "short",
    op: "create",
    value: { name: "short", private: false, memberIds: ["ana"] },
  });
  assert.equal((await place("channel:short")).status, 200);
  await change({ collection: "channels", key: "short", op: "delete" });
  const left = await hq.db.queryAll("SELECT id FROM stuff_places");
  assert.deepEqual(left, []);
});
