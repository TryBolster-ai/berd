import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { createHqServer } from "../hq-server.mjs";
import { splitSharedConversations } from "../workspace/directMessages.mjs";
import { startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
  await hq.db.exec("DELETE FROM tasks");
  await hq.db.exec("DELETE FROM notepad_blocks");
});
after(() => hq.close());

let count = 0;
const change = (as, body) =>
  hq.call("POST", "/workspace/changes", {
    as,
    body: { change: { id: `c-${process.pid}-${count++}`, ...body } },
  });
const seen = async (as) =>
  (await hq.call("GET", "/workspace", { as })).body.workspace;
const channelOf = async (as, id) =>
  (await seen(as)).channels.find((c) => c.id === id);
const newChannel = (as, key, value = {}) =>
  change(as, {
    collection: "channels",
    key,
    op: "create",
    value: { name: key, private: false, memberIds: [], ...value },
  });

test("a page from before the update cannot overwrite the workspace", async () => {
  const mine = await seen("ben");
  const res = await hq.call("PUT", "/workspace", {
    as: "ben",
    body: { ...mine, channels: [] },
  });
  assert.equal(res.status, 410);
  assert.ok(await channelOf("ana", "secret"));
  const setup = await hq.call("POST", "/workspace/setup", {
    as: "ben",
    body: { workspace: { ...mine, channels: [] }, replace: true },
  });
  assert.equal(setup.status, 409);
  assert.ok(await channelOf("ana", "bugs"));
});

test("two people's changes at the same moment are both kept", async () => {
  await newChannel("ana", "shared");
  const statuses = await Promise.all([
    change("ana", {
      collection: "channels",
      key: "shared",
      op: "update",
      set: { desc: "By Ana" },
      lists: { agentIds: { add: ["coder"] } },
    }),
    change("ben", {
      collection: "channels",
      key: "shared",
      op: "update",
      set: { name: "by-ben" },
      lists: { agentIds: { add: ["coo"] } },
    }),
  ]);
  assert.deepEqual(
    statuses.map((r) => r.status),
    [200, 200],
  );
  const after = await channelOf("ana", "shared");
  assert.equal(after.desc, "By Ana");
  assert.equal(after.name, "by-ben");
  assert.deepEqual(after.agentIds.sort(), ["coder", "coo"]);
});

test("a repeated change does not undo a later one", async () => {
  const body = {
    id: `again-${process.pid}`,
    collection: "channels",
    key: "shared",
    op: "update",
    set: { desc: "First" },
  };
  assert.equal((await change("ana", body)).body.status, "applied");
  await change("ben", { ...body, id: undefined, set: { desc: "Second" } });
  assert.equal((await change("ana", body)).body.status, "repeated");
  assert.equal((await channelOf("ana", "shared")).desc, "Second");
});

test("a private channel cannot be changed, replaced or found from outside", async () => {
  for (const body of [
    { op: "update", set: { private: false } },
    { op: "update", lists: { memberIds: { add: ["ben"] } } },
    { op: "delete" },
    { op: "create", value: { name: "secret", memberIds: ["ben"] } },
  ]) {
    const res = await change("ben", {
      collection: "channels",
      key: "secret",
      ...body,
    });
    assert.equal(res.status, 409, JSON.stringify(body));
  }
  assert.deepEqual((await channelOf("ana", "secret")).memberIds, ["ana"]);
  assert.equal(await channelOf("ben", "secret"), undefined);

  const hidden = {
    collection: "tasks",
    key: `t-hidden-${process.pid}`,
    op: "create",
    value: { title: "Hidden", channelId: "secret", assigneeId: "ana" },
  };
  assert.equal((await change("ben", hidden)).status, 409);
  const ben = await hq.listen("ben");
  assert.equal((await change("ana", hidden)).status, 200);
  await change("ana", {
    collection: "channels",
    key: "secret",
    op: "update",
    set: { desc: "Plans" },
  });
  const told = await ben.stop();
  assert.ok(!told.includes("Hidden") && !told.includes("Plans"));
  // Nor may a task be moved to where its owner cannot follow.
  await change("ben", { ...hidden, key: "t-ben", value: { title: "B" } });
  const moved = await change("ben", {
    collection: "tasks",
    key: "t-ben",
    op: "update",
    set: { channelId: "secret" },
  });
  assert.equal(moved.status, 409);
});

test("someone let into a channel is told to load it", async () => {
  await newChannel("ana", "invite", { private: true, memberIds: ["ana"] });
  const ben = await hq.listen("ben");
  await change("ana", {
    collection: "channels",
    key: "invite",
    op: "update",
    lists: { memberIds: { add: ["ben"] } },
  });
  const told = await ben.stop();
  assert.ok(told.includes("workspace_refresh"));
  assert.ok(await channelOf("ben", "invite"));
});

test("nobody can change who signs in as another person", async () => {
  await change("ben", {
    collection: "people",
    key: "ana",
    op: "update",
    set: { email: "ben@example.test", role: "Fired", x: 44 },
  });
  const ana = (await seen("ana")).people.find((p) => p.id === "ana");
  assert.equal(ana.email, "ana@example.test");
  assert.equal(ana.role, "Member");
  assert.equal(ana.x, 44);
  const twin = await change("ben", {
    collection: "people",
    key: "twin",
    op: "create",
    value: { name: "Twin", handle: "@twin", email: "ANA@example.test" },
  });
  assert.equal(twin.status, 409);
});

test("a removed person loses access, and nobody inherits it", async () => {
  await change("ana", {
    collection: "people",
    key: "eve",
    op: "create",
    value: { name: "Eve", handle: "@eve", email: "" },
  });
  await newChannel("ana", "eves", { private: true, memberIds: ["ana", "eve"] });
  await hq.call("POST", "/messages", {
    as: "ana",
    body: {
      threadKey: "dm:person:ana:eve",
      message: { id: "dm-eve", author: "ana", text: "Hi" },
    },
  });
  // One that the admin who removes them cannot see.
  await newChannel("ben", "bens", { private: true, memberIds: ["ben", "eve"] });
  await change("ana", { collection: "people", key: "eve", op: "delete" });
  assert.deepEqual((await channelOf("ana", "eves")).memberIds, ["ana"]);
  assert.deepEqual((await channelOf("ben", "bens")).memberIds, ["ben"]);
  const again = await change("ben", {
    collection: "people",
    key: "eve",
    op: "create",
    value: { name: "New Eve", handle: "@eve2", email: "" },
  });
  assert.equal(again.status, 409);
});

test("notepad lines from two devices are both kept, in order", async () => {
  const put = (id, after) =>
    change("ana", {
      collection: "dailyNotepads",
      key: "ana",
      op: "put",
      lines: [{ block: { id, type: "note", text: id }, after }],
    });
  await put("one", null);
  await Promise.all([put("two", "one"), put("three", "one")]);
  await put("one", null);
  const ids = (await seen("ana")).dailyNotepads.ana.map((b) => b.id);
  assert.equal(ids[0], "one");
  assert.deepEqual(ids.slice(1).sort(), ["three", "two"]);
});

test("a direct message is seen by its two people only", async () => {
  await hq.db.upsertUser({
    id: "cat",
    name: "cat",
    handle: "@cat",
    initials: "CA",
  });
  hq.tokens.cat = (await hq.db.createAuthSession("cat")).token;
  const key = "dm:person:ana:ben";
  const cat = await hq.listen("cat");
  const ben = await hq.listen("ben");
  const send = (as, id, threadKey = key) =>
    hq.call("POST", "/messages", {
      as,
      body: { threadKey, message: { id, author: as, text: `Text of ${id}` } },
    });
  assert.equal((await send("ana", "dm1")).status, 200);
  for (const wrong of [key, "dm:person:ana", "dm:person:ben:ana"])
    assert.equal((await send("cat", "dm2", wrong)).status, 403, wrong);
  assert.ok((await ben.stop()).includes("Text of dm1"));
  assert.ok(!(await cat.stop()).includes("dm1"));
  assert.equal((await seen("ben")).messages[key].at(-1).id, "dm1");
  assert.equal((await seen("cat")).messages[key], undefined);
  for (const [method, route] of [
    ["PATCH", "/messages/dm1"],
    ["POST", "/messages/dm1/reactions"],
  ]) {
    const body = { pinned: true, label: "+1", on: true };
    const res = await hq.call(method, route, { as: "cat", body });
    assert.equal(res.status, 404);
  }
});

test("a reaction is only its own person's", async () => {
  await hq.call("POST", "/messages", {
    as: "ana",
    body: {
      threadKey: "bugs",
      message: { id: "rx", author: "ana", text: "Vote" },
    },
  });
  const react = (as, on) =>
    hq.call("POST", "/messages/rx/reactions", {
      as,
      body: { label: "+1", on },
    });
  await Promise.all([react("ana", true), react("ben", true)]);
  await react("ana", true);
  const of = async (as) =>
    (await seen(as)).messages.bugs.find((m) => m.id === "rx").reactions;
  assert.deepEqual(await of("ana"), [{ label: "+1", count: 2, mine: true }]);
  await react("ana", false);
  assert.deepEqual(await of("ana"), [{ label: "+1", count: 1, mine: false }]);
  assert.deepEqual(await of("ben"), [{ label: "+1", count: 1, mine: true }]);
});

test("old shared conversations are split between the people in them", async () => {
  const old = async (threadKey, id, author, more = {}) =>
    hq.db.insertMessage(threadKey, {
      id,
      author,
      text: id,
      reactions: [],
      replies: [],
      ...more,
    });
  // Everyone's messages to Ana, with her own among them.
  await old("dm:person:ana", "s1", "ben");
  await old("dm:person:ana", "s2", "cat");
  await old("dm:person:ana", "s3", "ana");
  await old("dm:person:ana", "s4", "@coder", { isAgent: true });
  // Only Ana wrote to Cat, who answered.
  await old("dm:person:cat", "s5", "ana");
  await old("dm:person:cat", "s6", "cat");
  await old("dm:person:cat", "s7", "someone gone");
  await splitSharedConversations(hq.db);
  await splitSharedConversations(hq.db);
  const where = {};
  for (const id of ["s1", "s2", "s3", "s4", "s5", "s6", "s7"])
    where[id] = (await hq.db.getMessage(id)).thread_key;
  assert.equal(where.s1, "dm:person:ana:ben");
  assert.equal(where.s2, "dm:person:ana:cat");
  assert.equal(where.s3, "dm:person:ana:ana");
  assert.equal(where.s5, "dm:person:ana:cat");
  // A name that matches nobody makes the rest unclear, so it stays with Cat.
  assert.equal(where.s6, "dm:person:cat:cat");
  assert.equal(where.s7, "dm:person:cat:cat");
});

test("a new, empty server can be set up", async () => {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hq-empty-"));
  const db = new UnifiedDbAdapter({ sqlitePath: path.join(dataRoot, "hq.db") });
  await db.init();
  const server = createHqServer(db, {
    dataRoot,
    requireAuth: false,
    disableScheduler: true,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const at = `http://127.0.0.1:${server.address().port}/api/v1/workspace`;
  try {
    const before = await fetch(at);
    assert.equal(before.status, 200);
    assert.equal((await before.json()).workspace, null);
    const people = [{ id: "ana", name: "Ana", role: "Founder", email: "" }];
    const setup = await fetch(`${at}/setup`, {
      method: "POST",
      body: JSON.stringify({ workspace: { people, currentUserId: "ana" } }),
    });
    assert.equal(setup.status, 200);
    const { workspace } = await (await fetch(at)).json();
    assert.equal(workspace.people[0].name, "Ana");
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await server.files.stop();
    await db.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
  }
});
