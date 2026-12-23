import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { standInModel } from "./standInModel.mjs";

/* What people write to an agent alone is read once the chat is quiet, and what is
   useful to others goes to the company brain. */

// Chosen before the server is loaded: all servers of a process share the brains.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-brains-"));
process.env.BOLSTER_HQ_DATA_DIR = dataDir;
const { startServer } = await import("./helpers.mjs");
const { createHqServer } = await import("../hq-server.mjs");

const CHAT = "dm:to-agent:coder:ana";
const MINUTE = 60_000;
let hq;
let model;

before(async () => {
  hq = await startServer();
  model = standInModel();
  await hq.db.exec(
    `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json, status, unread, task, pos_x, pos_y)
     VALUES ('coder', '@coder', 'Coder', 'Claude Code', 0, '[]', 'idle', 0, 'Help', 0, 0)
     ON CONFLICT(id) DO UPDATE SET is_private = 0`,
  );
  for (const [id, members] of [
    ["all", null],
    ["leads", ["ana"]],
    ["others", ["ben"]],
  ])
    await hq.db.exec(
      `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, member_ids_json)
       VALUES (?, ?, 'v', '', 'main', '', '', 1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET is_private = excluded.is_private, member_ids_json = excluded.member_ids_json, is_brain = 1`,
      [id, `co/${id}`, members ? 1 : 0, JSON.stringify(members ?? [])],
    );
});
after(async () => {
  model.leave();
  await hq.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(async () => {
  model.forget();
  await hq.db.exec("DELETE FROM messages");
});

let count = 0;
const post = async (text, { as = "ana", threadKey = CHAT, ...more } = {}) => {
  const id = `m${++count}`;
  const res = await hq.call("POST", "/messages", {
    as,
    body: { threadKey, message: { id, text, ...more } },
  });
  assert.equal(res.status, 200);
  return id;
};
const later = (minutes) =>
  hq.server.chatReview.run(Date.now() + minutes * MINUTE);
const note = (brain, title, text) =>
  `<note brain="${brain}">\n<title>${title}</title>\n<text>\n${text}\n</text>\n</note>`;
const chat = async (as = "ana", key = CHAT) =>
  (await hq.call("GET", "/workspace", { as })).body.workspace.messages[key] ??
  [];
const find = async (as, query) =>
  (await hq.call("POST", "/brain/search", { as, body: { query } })).body.hits;
const asked = () => JSON.stringify(model.requests);

test("what helps others is saved, and only the person is told", async () => {
  await post("We ship with Falconpost from now on. My knee hurts.");
  await post("Answer from a private file", { isAgent: true, author: "@coder" });
  model.answers = [note("all", "Shipping", "Falconpost ships all orders.")];

  await later(10);
  assert.equal(model.requests.length, 0, "They may still be writing");

  const ben = await hq.listen("ben");
  await later(20);
  assert.match(asked(), /We ship with Falconpost/);
  // It may be made from what only this person can open.
  assert.doesNotMatch(asked(), /Answer from a private file/);

  const [hit] = await find("ben", "Falconpost");
  assert.equal(hit.title, "Shipping");
  assert.doesNotMatch(JSON.stringify(hit), /knee|ana/i);

  const told = (await chat()).at(-1);
  assert.deepEqual(
    [told.author, told.isAgent, told.card.title],
    ["@coder", true, "Shipping"],
  );
  assert.doesNotMatch(await ben.stop(), new RegExp(CHAT));

  // Whoever changes their mind deletes the page, and agents stop finding it.
  const { status } = await hq.call("POST", `/files/${told.card.fileId}/trash`, {
    as: "ana",
  });
  assert.equal(status, 200);
  assert.deepEqual(await find("ben", "Falconpost"), []);
});

test("a chat with nothing for others is read once, and stays as it is", async () => {
  await post("Rewrite this sentence for me");
  model.answers = ["<nothing/>"];
  await later(20);
  await later(600);
  assert.equal(model.requests.length, 1);
  assert.equal((await chat()).length, 1);
});

test("new, changed and threaded words are read, and not the rest again", async () => {
  const first = await post("Invoices go out on Mondays");
  model.answers = ["<nothing/>", "<nothing/>", "<nothing/>"];
  await later(20);

  await post("Refunds take a week");
  await later(20);
  const words = () => model.requests.at(-1).messages[0].content;
  assert.match(JSON.stringify(words()), /Refunds/);
  assert.doesNotMatch(JSON.stringify(words()), /Invoices/);

  await hq.call("PATCH", `/messages/${first}`, {
    as: "ana",
    body: { text: "Invoices go out on Fridays" },
  });
  await hq.call("POST", `/messages/${first}/replies`, {
    as: "ana",
    body: { reply: { id: "r1", text: "Except in August" } },
  });
  await later(20);
  assert.match(JSON.stringify(words()), /Fridays.*Except in August/);
});

test("a note only goes to a brain that the person may read", async () => {
  await post("The Osprey deal closes in May");
  model.answers = [
    [
      note("others", "Osprey elsewhere", "Osprey, not for Ana to write."),
      note("leads", "Osprey", "Osprey closes in May."),
    ].join("\n"),
  ];
  await later(20);
  assert.doesNotMatch(asked(), /co\/others/);
  assert.deepEqual(await find("ben", "Osprey"), []);
  assert.deepEqual(
    (await find("ana", "Osprey")).map((h) => h.repoId),
    ["leads"],
  );
  // What only some may read is not shown to the model, which could repeat it to all.
  await post("Is Osprey still on?");
  model.forget();
  model.answers = ["<nothing/>"];
  await later(20);
  assert.doesNotMatch(asked(), /closes in May/);
});

test("an agent cannot save from a private chat by itself", async () => {
  const say = async (threadKey) => {
    model.answers = [
      "Noted.\n[[remember: pay/kestrel.md | Kestrel | Kestrel is what Ana earns]]",
    ];
    const res = await fetch(`${hq.base}/agent-plugins/turn/stream`, {
      method: "POST",
      headers: { Authorization: `Bearer ${hq.tokens.ana}` },
      body: JSON.stringify({ agentId: "coder", threadKey, prompt: "Hi" }),
    });
    return res.text();
  };
  await say(CHAT);
  assert.deepEqual(await find("ben", "Kestrel"), []);
  assert.doesNotMatch(asked(), /\[\[remember/);
  await say("bugs");
  assert.equal((await find("ben", "Kestrel")).length, 1);
});

test("a chat is read again when that failed, and once when two servers try", async () => {
  await post("Tern is the new name of the app");
  model.answers = [
    () => {
      throw new Error("The model is down");
    },
    note("all", "Tern", "The app is called Tern."),
  ];
  await later(20);
  assert.deepEqual(await find("ben", "Tern"), []);
  // As during a deploy.
  const other = createHqServer(hq.db, {
    dataRoot: dataDir,
    disableScheduler: true,
  });
  const at = Date.now() + 200 * MINUTE;
  await Promise.all([hq.server, other].map((s) => s.chatReview.run(at)));
  await other.files.stop();
  assert.equal(model.requests.length, 2);
  assert.equal((await find("ben", "Tern")).length, 1);
});

test("other conversations, and chats from before, are left alone", async () => {
  await post("In a channel", { threadKey: "bugs" });
  await post("In a private channel", { threadKey: "secret" });
  await post("Between two people", { threadKey: "dm:person:ana:ben" });
  await hq.db.insertMessage(CHAT, {
    id: "old",
    author: "ana",
    text: "Written when nobody said it would be read",
  });
  await later(6000);
  assert.equal(model.requests.length, 0);
});

test("someone who lost the agent is not read any more", async () => {
  await post("Plover is on hold");
  await hq.db.exec(
    "UPDATE agents SET is_private = 1, member_ids_json = '[\"ben\"]' WHERE id = 'coder'",
  );
  await later(20);
  assert.equal(model.requests.length, 0);
  await hq.db.exec("UPDATE agents SET is_private = 0 WHERE id = 'coder'");
});
