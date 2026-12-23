import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { standInModel } from "./standInModel.mjs";

/* What people write is read once a conversation is quiet, and what is useful to others
   goes to the company brain. */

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
  await hq.join("cleo");
  model = standInModel();
  await hq.db.upsertChannel({
    ...(await hq.db.getChannel("secret")),
    id: "pair",
    name: "pair",
    memberIds: ["ana", "ben"],
  });
  await hq.db.exec(
    `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json, status, unread, task, pos_x, pos_y)
     VALUES ('coder', '@coder', 'Coder', 'Claude Code', 0, '[]', 'idle', 0, 'Help', 0, 0)
     ON CONFLICT(id) DO UPDATE SET is_private = 0`,
  );
  for (const [id, members] of [
    ["all", null],
    ["leads", ["ana"]],
    ["others", ["ben"]],
    ["both", ["ana", "ben"]],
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
/** What was new to the model in the last question. */
const fresh = () =>
  model.requests
    .at(-1)
    .messages[0].content.match(/<messages>[\s\S]*<\/messages>/)[0];
const find = async (as, query) =>
  (await hq.call("POST", "/brain/search", { as, body: { query } })).body.hits;
const asked = () => JSON.stringify(model.requests);
/** The brains that the model could last choose from. */
const offered = () =>
  ["all", "leads", "others", "both"].filter((id) =>
    asked().includes(`co/${id},`),
  );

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
    ["Bolster HQ", true, "Shipping"],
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
  assert.match(fresh(), /Refunds/);
  assert.doesNotMatch(fresh(), /Invoices/);

  await hq.call("PATCH", `/messages/${first}`, {
    as: "ana",
    body: { text: "Invoices go out on Fridays" },
  });
  await hq.call("POST", `/messages/${first}/replies`, {
    as: "ana",
    body: { reply: { id: "r1", text: "Except in August" } },
  });
  await later(20);
  assert.match(fresh(), /Fridays[\s\S]*Except in August/);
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
  assert.deepEqual(offered(), ["all", "leads", "both"]);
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
  assert.doesNotMatch(asked(), /Osprey closes in May/);
});

test("in an open channel everyone is told, and it says who does what", async () => {
  await post("I look after billing now", { threadKey: "bugs" });
  await post("Great, Dunlin is yours", { as: "ben", threadKey: "bugs" });
  model.answers = [note("all", "Dunlin", "Ana looks after Dunlin billing.")];
  await later(20);
  assert.match(
    fresh(),
    /from="ana"[^>]*>\nI look after billing now[\s\S]*from="ben"[^>]*>\nGreat/,
  );
  // What everyone can read already does not have to go in a private one.
  assert.deepEqual(offered(), ["all"]);
  assert.equal((await chat("ben", "bugs")).at(-1).card.title, "Dunlin");
});

test("what several people wrote in private names none of them", async () => {
  for (const threadKey of ["pair", "dm:person:ana:ben"]) {
    model.forget();
    await post("Gannet moves to Oslo", { threadKey });
    await post("In June", { as: "ben", threadKey });
    model.answers = [note("both", "Gannet", "Gannet moves to Oslo in June.")];
    await later(20);
    assert.match(
      fresh(),
      /from="Person 1"[^>]*>\nGannet[\s\S]*from="Person 2"[^>]*>\nIn June/,
      threadKey,
    );
    // Only what all of them may read, as with the answers of an agent.
    assert.deepEqual(offered(), ["all", "both"], threadKey);
    for (const who of ["ana", "ben"])
      assert.equal((await chat(who, threadKey)).at(-1).card.title, "Gannet");
  }
});

test("only the members of a private channel are told", async () => {
  await post("Smew is our new supplier", { threadKey: "secret" });
  model.answers = [note("all", "Smew", "Smew supplies us.")];
  const ben = await hq.listen("ben");
  await later(20);
  assert.doesNotMatch(await ben.stop(), /message_created/);
  assert.equal((await chat("ana", "secret")).length, 2);
});

test("a private channel that is gone is not read", async () => {
  await post("Knot is for sale", { threadKey: "pair" });
  const channel = await hq.db.getChannel("pair");
  await hq.db.exec("DELETE FROM channels WHERE id = 'pair'");
  await later(20);
  assert.equal(model.requests.length, 0);
  await hq.db.upsertChannel(channel);
});

test("a conversation that never stops is read all the same", async () => {
  const at = (minutes) => new Date(Date.now() + minutes * MINUTE).toISOString();
  const first = await post("Teal is live", { threadKey: "bugs" });
  await hq.db.exec(
    "UPDATE messages SET created_at = ?, brain_review = ? WHERE id = ?",
    [at(-300), at(-1), first],
  );
  await post("And so on", { threadKey: "bugs" });
  model.answers = ["<nothing/>"];
  await later(0);
  assert.match(asked(), /Teal is live/);
  assert.doesNotMatch(asked(), /And so on/);
});

test("an agent cannot save from a private conversation by itself", async () => {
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
  for (const threadKey of [CHAT, "secret", "dm:person:ana:ben", "gone"])
    await say(threadKey);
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

test("what was written before all this is left alone", async () => {
  for (const threadKey of [CHAT, "bugs", "secret", "dm:person:ana:ben"])
    await hq.db.insertMessage(threadKey, {
      id: `old ${threadKey}`,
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

/** Answers with a note after something else happened, as while a model thinks. */
const meanwhile = (happens, answer) => async () => {
  await happens();
  return answer;
};

test("what someone changes or deletes while the model thinks is not saved", async () => {
  const kept = note("all", "Wigeon", "Wigeon is our new name.");
  const first = await post("Wigeon is our new name");
  model.answers = [
    meanwhile(
      () =>
        hq.call("PATCH", `/messages/${first}`, {
          as: "ana",
          body: { text: "Forget that" },
        }),
      kept,
    ),
    "<nothing/>",
  ];
  await later(20);
  assert.deepEqual(await find("ben", "Wigeon"), []);
  // Read again, as it is now.
  await later(100);
  assert.match(fresh(), /Forget that/);

  const second = await post("Wigeon it is");
  model.answers = [
    meanwhile(
      () => hq.call("DELETE", `/messages/${second}`, { as: "ana" }),
      kept,
    ),
  ];
  await later(20);
  assert.deepEqual(await find("ben", "Wigeon"), []);
  await later(6000);
  assert.equal(model.requests.length, 3);
});

test("nothing is saved where the readers changed while the model thought", async () => {
  const leads = (isPrivate) =>
    hq.db.exec("UPDATE repositories SET is_private = ? WHERE id = 'leads'", [
      isPrivate ? 1 : 0,
    ]);
  await post("Scaup is only for the leads");
  model.answers = [
    meanwhile(() => leads(false), note("leads", "Scaup", "Scaup is secret.")),
    "<nothing/>",
  ];
  await later(20);
  assert.deepEqual(await find("ben", "Scaup"), []);
  // The model is asked once more, and told who would read it now.
  await later(100);
  assert.match(asked(), /co\/leads, read by everyone/);
  await leads(true);

  const pair = await hq.db.getChannel("pair");
  await post("Merlin is on hold", { threadKey: "pair" });
  model.answers = [
    meanwhile(
      () => hq.db.upsertChannel({ ...pair, memberIds: ["ana", "ben", "cleo"] }),
      note("both", "Merlin", "Merlin is on hold."),
    ),
  ];
  await later(20);
  assert.deepEqual(await find("ana", "Merlin"), []);
  await hq.db.upsertChannel(pair);
});

test("nothing is saved that nobody is told about", async (t) => {
  await post("Avocet starts on Monday");
  model.answers = [note("all", "Avocet", "Avocet starts on Monday.")];
  const failing = t.mock.method(hq.db, "insertMessage", async () => {
    throw new Error("No connection");
  });
  await later(20);
  failing.mock.restore();
  assert.equal(model.requests.length, 1);
  assert.deepEqual(await find("ben", "Avocet"), []);
  const { files } = (await hq.call("GET", "/files", { as: "ben" })).body;
  assert.ok(!files.some((f) => f.title === "Avocet"));

  // Nor is it left where agents find it when there is no page to delete.
  await post("Curlew starts on Monday");
  model.answers = [note("all", "Curlew", "Curlew starts on Monday.")];
  t.mock.method(hq.server.files.brain, "written", async () => {
    throw new Error("No page");
  });
  await later(20);
  assert.equal(model.requests.length, 2);
  assert.deepEqual(await find("ben", "Curlew"), []);
  assert.doesNotMatch(JSON.stringify(await chat()), /Curlew"/);
});

test("a server that ends tells about what it saved, and saves nothing after that", async (t) => {
  const start = () =>
    createHqServer(hq.db, { dataRoot: dataDir, disableScheduler: true });
  const at = Date.now() + 20 * MINUTE;
  const saved = note("all", "Grebe", "Grebe is live.");

  await post("Grebe is live");
  const early = start();
  model.answers = [meanwhile(() => void early.chatReview.stop(), saved)];
  await early.chatReview.run(at);
  assert.deepEqual(await find("ben", "Grebe"), []);
  await early.files.stop();

  // The next one reads it. Asked to end just as it saves, it finishes that.
  const next = start();
  model.answers = [saved];
  const insert = hq.db.insertMessage.bind(hq.db);
  const telling = new Promise((tells) => {
    t.mock.method(hq.db, "insertMessage", async (...message) => {
      tells();
      await new Promise((r) => setTimeout(r, 50));
      return insert(...message);
    });
  });
  const running = next.chatReview.run(at + 100 * MINUTE);
  await telling;
  await next.chatReview.stop();
  assert.equal((await chat()).at(-1).card.title, "Grebe");
  await running;
  await next.files.stop();
});

test("words that no model accepts are asked about less and less, in a busy chat too", async (t) => {
  t.mock.method(console, "error", () => {});
  const start = Date.now();
  await post("Something no model accepts", { threadKey: "bugs" });
  let asks = 0;
  for (let hours = 1; hours < 30 * 24; hours += 1) {
    const now = start + hours * 60 * MINUTE;
    const id = `hour${hours}`;
    await hq.db.insertMessage("bugs", {
      id,
      author: "ben",
      text: `Hour ${hours}.`,
    });
    await hq.db.exec(
      "UPDATE messages SET created_at = ?, brain_review = ? WHERE id = ?",
      [new Date(now).toISOString(), new Date(now).toISOString(), id],
    );
    model.answers = [
      () => {
        if (!/no model accepts/.test(fresh())) return "<nothing/>";
        asks += 1;
        throw new Error("Refused");
      },
    ];
    await hq.server.chatReview.run(now);
  }
  // It was every hour, for as long as anyone wrote something new.
  assert.ok(asks > 5 && asks < 40, `asked ${asks} times in 30 days`);
  assert.match(fresh(), /Hour 7\d\d/, "The others are read all the same");
});

test("a very long conversation is read in parts, all of it", async () => {
  for (const part of ["one", "two", "three"])
    await post(`Part ${part} ${"x".repeat(35_000)}`);
  model.answers = ["<nothing/>", "<nothing/>", "<nothing/>"];
  for (const minutes of [20, 25, 30, 35]) await later(minutes);
  assert.equal(model.requests.length, 3);
  assert.match(fresh(), /Part three/);
});

test("the model is told what was said just before, for confidence that was asked for", async () => {
  await hq.db.insertMessage("dm:person:ana:ben", {
    id: "from-before-all-this",
    author: "ana",
    text: "Nobody said this would be read",
  });
  const threadKey = "dm:person:ana:ben";
  await post("Between us: we may close Oslo", { threadKey });
  model.answers = ["<nothing/>", "<nothing/>"];
  await later(20);
  await post("So it ends in March", { as: "ben", threadKey });
  await later(40);
  const before = asked()
    .match(/<before>.*?<\/before>/g)
    .at(-1);
  assert.match(before, /Between us: we may close Oslo/);
  assert.doesNotMatch(asked(), /Nobody said this/);
  assert.doesNotMatch(fresh(), /Between us/);
});

test("someone in a private conversation is not named, although they wrote nothing", async (t) => {
  t.mock.method(console, "error", () => {});
  await hq.db.exec("UPDATE users SET name = 'Benedict' WHERE id = 'ben'");
  await post("Benedict takes over Gadwall in May", {
    threadKey: "dm:person:ana:ben",
  });
  model.answers = [
    note("all", "Gadwall", "Benedict takes over Gadwall."),
    note("all", "Gadwall", "Benedict takes over Gadwall."),
  ];
  await later(20);
  assert.deepEqual(await find("ben", "Gadwall"), []);
  // Everyone has read it in an open channel.
  await post("Benedict takes over Gadwall in May", { threadKey: "bugs" });
  await later(20);
  assert.equal((await find("ben", "Gadwall")).length, 1);
  await hq.db.exec("UPDATE users SET name = 'ben' WHERE id = 'ben'");
});

const saveOne = async (word, { threadKey, brain = "all" }) => {
  await post(`${word} ships in May`, { threadKey });
  model.answers = [note(brain, `${word} plan`, `${word} ships in May.`)];
  await later(20);
  return (await chat("ana", threadKey)).at(-1);
};
const takeBack = async (as, id) =>
  (await hq.call("DELETE", `/messages/${id}/page`, { as })).status;

test("people in a private conversation can take back what was saved from it", async () => {
  const threadKey = "dm:person:ana:ben";
  const told = await saveOne("Pintail", { threadKey });
  const { fileId } = told.card;
  assert.equal(told.card.canTakeBack, true);
  // Someone wrote in it, and someone put it in the trash, where all could still read it.
  await hq.call("PATCH", `/files/${fileId}`, {
    as: "cleo",
    body: { title: "Pintail and more" },
  });
  await hq.call("POST", `/files/${fileId}/trash`, { as: "ben" });

  assert.equal(await takeBack("cleo", told.id), 404);
  const ben = await hq.listen("ben");
  assert.equal(await takeBack("ana", told.id), 200);
  const heard = await ben.stop();
  assert.ok(heard.split("message_deleted")[1]?.includes(told.id));
  for (const as of ["ana", "ben", "cleo"]) {
    assert.equal(
      (await hq.call("GET", `/files/${fileId}`, { as })).status,
      404,
    );
    assert.deepEqual(await find(as, "Pintail"), []);
  }
  assert.doesNotMatch(JSON.stringify(await chat("ben", threadKey)), /plan/);
  // Nor does the history of the brain say what it was about, which all can read.
  const { commits } = (
    await hq.call("GET", "/brain/commits?repoId=all&limit=50", { as: "cleo" })
  ).body;
  assert.ok(commits.length > 0);
  assert.doesNotMatch(JSON.stringify(commits), /pintail/i);
  const left = await hq.db.queryAll(
    "SELECT * FROM brain_docs WHERE LOWER(title || summary) LIKE '%pintail%'",
  );
  assert.deepEqual(left, []);
});

test("nobody can delete a page that was not saved from their conversation", async () => {
  const open = await saveOne("Garganey", { threadKey: "bugs" });
  assert.equal(open.card.canTakeBack, false);
  assert.equal(await takeBack("ana", open.id), 403);

  // A message that only says it is about that page, or about no page.
  const { fileId } = open.card;
  for (const card of [{ title: "x", sub: "", fileId }, undefined]) {
    const id = await post("Look", { isAgent: true, author: "@coder", card });
    assert.notEqual(await takeBack("ana", id), 200);
  }
  assert.equal(await takeBack("ana", await post("My words")), 404);
  assert.equal((await find("ben", "Garganey")).length, 1);
});

test("taking a page back never deletes what others put in it", async () => {
  const told = await saveOne("Shoveler", { threadKey: CHAT });
  const { file } = (
    await hq.call("POST", "/files", {
      as: "ben",
      body: { kind: "page", title: "Ben's own", parentId: told.card.fileId },
    })
  ).body;
  assert.equal(await takeBack("ana", told.id), 409);
  assert.equal((await chat()).at(-1).id, told.id);
  await hq.call("PATCH", `/files/${file.id}`, {
    as: "ben",
    body: { parentId: null },
  });
  assert.equal(await takeBack("ana", told.id), 200);
  assert.equal(
    (await hq.call("GET", `/files/${file.id}`, { as: "ben" })).status,
    200,
  );
});
