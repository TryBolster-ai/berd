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

const LOST = "dm:agent-lost:coder";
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
      assert.equal(await where(n, name), LOST);
  };
  await check();
  for (const as of ["ana", "ben"])
    assert.doesNotMatch(JSON.stringify(await seen(as)), /-hello|-who|to-who/);
  assert.equal(
    (
      await hq.db.queryOne("SELECT channel_id FROM blob_objects WHERE id = ?", [
        file,
      ])
    ).channel_id,
    chat("coder", "ben"),
  );
  // Whoever has that name later does not get them.
  await hq.db.exec("UPDATE users SET name = 'someone gone' WHERE id = 'ana'");
  assert.equal(await splitAgentChats(hq.db), false);
  await hq.db.exec("UPDATE users SET name = 'ana' WHERE id = 'ana'");
  await check();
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

/** An old shared chat with an agent of its own, split. Gives who can open each of its
    messages now. `rows` are `[seconds, author]`, with "@" for an answer. */
const split = async (agent, rows, ...later) => {
  const ids = [];
  for (const some of [rows, ...later]) {
    for (const [seconds, author] of some) {
      const id = `msg-${1_710_000_000_000 + seconds * 1000}-${agent}-${ids.length}`;
      ids.push(id);
      await hq.db.insertMessage(`dm:agent:${agent}`, {
        id,
        author,
        isAgent: author.startsWith("@"),
        text: "x",
      });
    }
    await splitAgentChats(hq.db);
  }
  const keys = await Promise.all(
    ids.map(async (id) => (await hq.db.getMessage(id)).thread_key),
  );
  return keys.map((key) =>
    key.startsWith("dm:to-agent:") ? key.split(":")[3] : null,
  );
};

test("an answer whose asker is not sure goes to nobody", async () => {
  // Answers used to be named after the moment they were there. Two people waited.
  assert.deepEqual(
    await split("both", [
      [0, "ana"],
      [5, "ben"],
      [9, "@x"],
      [12, "@x"],
    ]),
    ["ana", "ben", null, null],
  );
  // Here nobody else did, however long it took.
  assert.deepEqual(
    await split("turns", [
      [0, "ana"],
      [40, "@x"],
      [60, "ben"],
      [90, "@x"],
    ]),
    ["ana", "ana", "ben", "ben"],
  );
  assert.deepEqual(
    await split("alone", [
      [0, "ana"],
      [4000, "@x"],
    ]),
    ["ana", "ana"],
  );
  assert.deepEqual(
    await split("hours", [
      [0, "ana"],
      [9, "@x"],
      [50, "ben"],
      [59, "@x"],
      [9000, "@x"],
    ]),
    ["ana", "ana", "ben", "ben", null],
  );
});

test("an answer that is stored after its question was moved follows it", async () => {
  assert.deepEqual(
    await split(
      "late",
      [
        [0, "ana"],
        [1, "ben"],
        [2, "someone gone"],
      ],
      [
        [0.001, "@x"],
        [1.001, "@x"],
        [2.001, "@x"],
      ],
    ),
    ["ana", "ben", null, "ana", "ben", null],
  );
});

test("thousands of messages are split at once, by two servers at the same moment", async () => {
  const people = ["ana", "ben", "someone gone"];
  const count = 6_000;
  const at = 1_720_000_000_000;
  const rows = Array.from({ length: count }, (_, i) => {
    const turn = Math.floor(i / 2);
    const isAgent = i % 2;
    return [
      `msg-${at + turn * 5_000 + isAgent}-many`,
      isAgent ? "@many" : people[turn % 3],
      isAgent,
      // Stored in some other order than they were written.
      (i * 7) % count,
    ];
  });
  for (let i = 0; i < count; i += 500) {
    const part = rows.slice(i, i + 500);
    await hq.db.exec(
      `INSERT INTO messages (id, thread_key, author, is_agent, time_label, body, sort_order, created_at)
       VALUES ${part.map(() => "(?, 'dm:agent:many', ?, ?, '', 'x', ?, '2026-01-01')").join(", ")}`,
      part.flat(),
    );
  }
  const started = Date.now();
  await Promise.all([splitAgentChats(hq.db), splitAgentChats(hq.db)]);
  assert.ok(
    Date.now() - started < 5_000,
    "HQ cannot start before this is done",
  );

  for (const [i, key] of [
    chat("many", "ana"),
    chat("many", "ben"),
    "dm:agent-lost:many",
  ].entries()) {
    const theirs = await hq.db.queryAll(
      "SELECT id, sort_order FROM messages WHERE thread_key = ? ORDER BY sort_order",
      [key],
    );
    const expected = rows
      .filter((_, n) => Math.floor(n / 2) % 3 === i)
      .map(([id]) => id);
    assert.deepEqual(
      theirs.map((m) => m.id),
      expected,
    );
    assert.deepEqual(
      theirs.map((m) => Number(m.sort_order)),
      expected.map((_, n) => n),
    );
  }
});
