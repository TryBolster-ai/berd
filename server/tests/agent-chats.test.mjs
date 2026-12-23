import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { splitAgentChats } from "../workspace/agentChats.mjs";
import { startServer } from "./helpers.mjs";

/* A person's chat with an agent is theirs alone. */
let hq;
before(async () => {
  hq = await startServer();
  for (const [id, members] of [
    ["coder", null],
    ["helper", ["ana"]],
  ])
    await hq.db.exec(
      `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json, status, unread, task, pos_x, pos_y)
       VALUES (?, ?, ?, 'Claude Code', ?, ?, 'idle', 0, 'Help', 0, 0)
       ON CONFLICT(id) DO UPDATE SET is_private = excluded.is_private, member_ids_json = excluded.member_ids_json`,
      [id, `@${id}`, id, members ? 1 : 0, JSON.stringify(members ?? [])],
    );
});
after(() => hq.close());

const chat = (agent, person) => `dm:to-agent:${agent}:${person}`;
const send = (as, threadKey, id, more) =>
  hq.call("POST", "/messages", {
    as,
    body: { threadKey, message: { id, text: `Text of ${id}`, ...more } },
  });
const seen = async (as) =>
  (await hq.call("GET", "/workspace", { as })).body.workspace.messages;

test("nobody else can read what someone writes to an agent", async () => {
  const ben = await hq.listen("ben");
  const sent = [];
  for (const [i, key] of ["dm:agent:coder", chat("coder", "ana")].entries())
    sent.push((await send("ana", key, `ac${i}`)).status);
  await send("ana", chat("coder", "ana"), "ac2", {
    isAgent: true,
    author: "@coder",
  });
  await hq.call("POST", "/presence/typing", {
    as: "ana",
    body: { threadKey: chat("coder", "ana"), isTyping: true },
  });
  assert.doesNotMatch(await ben.stop(), /Text of ac|typing/);
  assert.doesNotMatch(JSON.stringify(await seen("ben")), /Text of ac/);
  // A page from before the update still sends the shared name.
  assert.deepEqual(sent, [403, 200]);
  assert.deepEqual(
    (await seen("ana"))[chat("coder", "ana")].map((m) => m.id),
    ["ac1", "ac2"],
  );
});

test("nobody else can write in it, change it or open its files", async () => {
  const key = chat("coder", "ana");
  for (const wrong of [key, `${key}:ben`, "dm:agent:coder", chat("coder", "")])
    assert.equal((await send("ben", wrong, "ac3")).status, 403, wrong);
  for (const [method, route] of [
    ["PATCH", "/messages/ac1"],
    ["POST", "/messages/ac1/reactions"],
    ["POST", "/messages/ac1/replies"],
    ["DELETE", "/messages/ac2"],
  ]) {
    const body = {
      ...{ pinned: true, label: "+1", on: true },
      reply: { id: "r", text: "Hi" },
    };
    const res = await hq.call(method, route, { as: "ben", body });
    assert.equal(res.status, 404, route);
  }
  const upload = (as) =>
    hq.call("POST", "/blobs", {
      as,
      body: {
        filename: "a.txt",
        contentText: "A",
        category: "chat",
        channelId: key,
      },
    });
  assert.equal((await upload("ben")).status, 403);
  const { id } = (await upload("ana")).body.blob;
  const open = async (as) =>
    (await hq.call("GET", `/blobs/${id}`, { as })).status;
  assert.deepEqual([await open("ana"), await open("ben")], [200, 404]);
});

test("a chat with a private agent is only for those who may use the agent", async () => {
  assert.equal((await send("ana", chat("helper", "ana"), "ac4")).status, 200);
  assert.equal((await send("ben", chat("helper", "ben"), "ac5")).status, 403);
  assert.equal((await send("ana", chat("nobody", "ana"), "ac6")).status, 403);
});

test("someone new cannot get the id of whoever wrote with an agent", async () => {
  await hq.db.insertMessage(chat("coder", "gone"), {
    id: "ac7",
    author: "gone",
    text: "Mine",
  });
  const res = await hq.call("POST", "/workspace/changes", {
    as: "ana",
    body: {
      change: {
        id: `ac-${process.pid}`,
        collection: "people",
        op: "create",
        key: "gone",
        value: { name: "New", handle: "@new-one" },
      },
    },
  });
  assert.equal(res.status, 409);
});

test("old shared chats are split between the people in them", async () => {
  const at = (n) => `msg-${1_700_000_000_000 + n}`;
  const old = (id, author, isAgent = false, text = id) =>
    hq.db.insertMessage("dm:agent:coder", { id, author, isAgent, text });
  const file = "blob_00aa";
  await hq.db.exec(
    `INSERT INTO blob_objects (id, filename, sha256, storage_key, category, channel_id, uploaded_by, created_at)
     VALUES (?, 'a.txt', 'x', 'k', 'chat', 'dm:agent:coder', 'ben', '2026-01-01')`,
    [file],
  );
  await old(`${at(0)}-hello`, "@coder", true);
  await old(`${at(1000)}-ana`, "ana");
  await old(`${at(2000)}-ben`, "ben", false, `See brain-blob://${file}`);
  // Ben's answer came first. Each is named after the moment it was asked for.
  await old(`${at(2001)}-to-ben`, "@coder", true);
  await old(`${at(1001)}-to-ana`, "@coder", true);
  await old(`${at(3000)}-who`, "someone gone");
  await old(`${at(3001)}-to-who`, "@coder", true);
  assert.equal(await splitAgentChats(hq.db), true);

  const where = async (n, name) =>
    (await hq.db.getMessage(`${at(n)}-${name}`)).thread_key;
  const check = async () => {
    assert.equal(await where(1000, "ana"), chat("coder", "ana"));
    assert.equal(await where(1001, "to-ana"), chat("coder", "ana"));
    assert.equal(await where(2000, "ben"), chat("coder", "ben"));
    assert.equal(await where(2001, "to-ben"), chat("coder", "ben"));
    // Nobody knows whose these are, so they are kept where nobody can open them.
    for (const [n, name] of [
      [0, "hello"],
      [3000, "who"],
      [3001, "to-who"],
    ])
      assert.equal(await where(n, name), "dm:agent:coder");
  };
  await check();
  for (const as of ["ana", "ben"])
    assert.equal((await seen(as))["dm:agent:coder"], undefined);
  assert.equal(
    (
      await hq.db.queryOne("SELECT channel_id FROM blob_objects WHERE id = ?", [
        file,
      ])
    ).channel_id,
    chat("coder", "ben"),
  );
  // Again, also after the server from before the update stored one more.
  assert.equal(await splitAgentChats(hq.db), false);
  await old(`${at(9000)}-late`, "ben");
  assert.equal(await splitAgentChats(hq.db), true);
  assert.equal(await where(9000, "late"), chat("coder", "ben"));
  await check();
  assert.deepEqual(
    (await seen("ben"))[chat("coder", "ben")].map((m) => m.id),
    [`${at(2000)}-ben`, `${at(2001)}-to-ben`, `${at(9000)}-late`],
  );
});
