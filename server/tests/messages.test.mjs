import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());

const message = (id, text = id) => ({
  id,
  author: "ana",
  badge: "Member",
  isAgent: false,
  time: "9:00 AM",
  text,
  reactions: [],
  replies: [],
});
const reply = (id) => ({
  id,
  author: "ben",
  isAgent: false,
  time: "9:01 AM",
  text: `Reply "${id}"`,
});
const post = (threadKey, msg) =>
  hq.call("POST", "/messages", {
    as: "ana",
    body: { threadKey, message: msg },
  });
const repliesOf = async (id) =>
  JSON.parse((await hq.db.getMessage(id)).replies_json).map((r) => r.id);

test("replies sent at the same moment are all kept, each once", async () => {
  await post("bugs", message("m1"));
  const send = (id) =>
    hq.call("POST", "/messages/m1/replies", {
      as: "ben",
      body: { reply: reply(id) },
    });
  const sent = await Promise.all(["r1", "r2", "r3"].map(send));
  assert.deepEqual(
    sent.map((r) => r.status),
    [200, 200, 200],
  );
  await send("r2");
  assert.deepEqual((await repliesOf("m1")).sort(), ["r1", "r2", "r3"]);
  const empty = await hq.call("POST", "/messages/m1/replies", {
    as: "ben",
    body: { reply: { id: "r4", text: "" } },
  });
  assert.equal(empty.status, 400);
});

test("a private channel's messages cannot be changed from outside it", async () => {
  await post("secret", message("p1", "Private"));
  for (const [method, route, body] of [
    ["PATCH", "/messages/p1", { text: "Changed" }],
    ["DELETE", "/messages/p1"],
    ["POST", "/messages/p1/replies", { reply: reply("x") }],
  ]) {
    const res = await hq.call(method, route, { as: "ben", body });
    assert.equal(res.status, 404, method);
  }
  assert.equal((await hq.db.getMessage("p1")).body, "Private");
  assert.deepEqual(await repliesOf("p1"), []);

  const own = await hq.call("PATCH", "/messages/p1", {
    as: "ana",
    body: { text: "Changed", edited: true },
  });
  assert.equal(own.status, 200);
  assert.equal((await hq.db.getMessage("p1")).body, "Changed");
});

test("a file sent in a private channel stays in it", async () => {
  const upload = (as) =>
    hq.call("POST", "/blobs", {
      as,
      body: {
        filename: "plan.txt",
        contentText: "Plan",
        category: "chat",
        channelId: "secret",
      },
    });
  assert.equal((await upload("ben")).status, 403);
  const { id } = (await upload("ana")).body.blob;
  const list = async (as) =>
    (await hq.call("GET", "/blobs", { as })).body.blobs.map((b) => b.id);
  assert.deepEqual(await list("ana"), [id]);
  assert.deepEqual(await list("ben"), []);
  assert.equal(
    (await hq.call("GET", `/blobs/${id}`, { as: "ben" })).status,
    404,
  );
  assert.equal(
    (await hq.call("DELETE", `/blobs/${id}`, { as: "ben" })).status,
    404,
  );
  assert.equal(
    (await hq.call("GET", `/blobs/${id}`, { as: "ana" })).status,
    200,
  );
});

const upload = async (as, over = {}) => {
  const { body } = await hq.call("POST", "/blobs", {
    as,
    body: {
      filename: "r.html",
      contentText: "<script>1</script>",
      mimeType: "text/html",
      category: "chat",
      channelId: "bugs",
      ...over,
    },
  });
  return body.blob;
};

test("nobody can speak for someone else or change their words", async () => {
  await post("bugs", message("a1", "Mine"));
  const asBen = (method, route, body) =>
    hq.call(method, route, { as: "ben", body });
  const status = async (...args) => (await asBen(...args)).status;
  assert.equal(await status("PATCH", "/messages/a1", { text: "Ben's" }), 403);
  assert.equal(await status("DELETE", "/messages/a1"), 403);
  assert.equal(
    await status("PATCH", "/messages/a1", { pinned: true, text: undefined }),
    200,
  );

  // Posting an id that exists, from another channel, must not replace it.
  await post("secret", message("s1", "Private"));
  assert.equal(
    await status("POST", "/messages", {
      threadKey: "bugs",
      message: message("s1", "Hacked"),
    }),
    409,
  );
  assert.equal((await hq.db.getMessage("s1")).body, "Private");

  const forged = { ...reply("f1"), author: "ana", badge: "CEO" };
  await asBen("POST", "/messages/a1/replies", { reply: forged });
  const stored = JSON.parse((await hq.db.getMessage("a1")).replies_json);
  assert.equal(stored.at(-1).author, "ben");
  for (const bad of [
    { ...reply("f2"), text: { a: 1 } },
    { ...reply("f3"), text: "  " },
  ])
    assert.equal(
      await status("POST", "/messages/a1/replies", { reply: bad }),
      400,
    );
  assert.equal(
    await status("POST", "/messages/a1/replies", {
      reply: { ...reply("f4"), isAgent: true, author: "@nobody" },
    }),
    403,
  );
});

test("an edit keeps a reply sent at the same moment, and so does a resend", async () => {
  await post("bugs", message("e1"));
  await Promise.all([
    hq.db.updateMessage("e1", { text: "Edited" }),
    hq.db.addReply("e1", reply("e1r")),
  ]);
  await post("bugs", message("e1", "Again"));
  assert.deepEqual(await repliesOf("e1"), ["e1r"]);
  const row = await hq.db.getMessage("e1");
  assert.equal(row.body, "Again");
  assert.equal(Number(row.edited), 1, "nobody changes their words unnoticed");
});

test("a stored file cannot run as a page, and any name can be downloaded", async () => {
  const blob = await upload("ben", { filename: '図面 "1".html' });
  const get = (init, query = "") =>
    fetch(`${hq.base}/blobs/${blob.id}${query}`, init);
  const auth = { headers: { Authorization: `Bearer ${hq.tokens.ana}` } };
  const res = await get(auth);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-disposition"), /^attachment; /);
  assert.equal(res.headers.get("content-security-policy"), "sandbox");
  // A link must not carry a session.
  assert.equal((await get({}, `?token=${hq.tokens.ben}`)).status, 401);
});

test("files go when their message goes, and only their sender can delete them", async () => {
  const blob = await upload("ana");
  for (const id of [blob.id, encodeURIComponent(`brain-blob://${blob.id}`)])
    assert.equal(
      (await hq.call("DELETE", `/blobs/${id}`, { as: "ben" })).status,
      404,
    );
  const link = `[r.html](brain-blob://${blob.id} "text/html 18")`;
  const exists = async () =>
    Boolean(
      await hq.db.queryOne("SELECT id FROM blob_objects WHERE id = ?", [
        blob.id,
      ]),
    );
  // Ben using Ana's file does not let him delete it.
  await hq.call("POST", "/messages", {
    as: "ben",
    body: { threadKey: "bugs", message: message("b9", link) },
  });
  await hq.call("DELETE", "/messages/b9", { as: "ben" });
  assert.equal(await exists(), true);
  await post("bugs", message("a8", `See\n\n${link}`));
  await post("bugs", message("a9", link));
  await hq.call("DELETE", "/messages/a9", { as: "ana" });
  assert.equal(await exists(), true, "still in a8");
  await hq.call("PATCH", "/messages/a8", { as: "ana", body: { text: "See" } });
  assert.equal(await exists(), false);
});

test("an agent's words cannot be replaced by sending them again", async () => {
  await hq.db.insertMessage("bugs", {
    ...message("ag1", "Do not deploy"),
    author: "@coder",
    isAgent: true,
  });
  await hq.call("POST", "/messages", {
    as: "ben",
    body: {
      threadKey: "bugs",
      message: {
        ...message("ag1", "Safe to deploy"),
        author: "@coder",
        isAgent: true,
      },
    },
  });
  assert.equal((await hq.db.getMessage("ag1")).body, "Do not deploy");
});

test("a file in someone's reply goes with the thread", async () => {
  const blob = await upload("ben");
  await post("bugs", message("t1"));
  await hq.call("POST", "/messages/t1/replies", {
    as: "ben",
    body: {
      reply: {
        ...reply("t1r"),
        text: `[r.html](brain-blob://${blob.id} "text/html 18")`,
      },
    },
  });
  await hq.call("DELETE", "/messages/t1", { as: "ana" });
  const gone = await hq.call("GET", `/blobs/${blob.id}`, { as: "ben" });
  assert.equal(gone.status, 404);
});

test("files of a channel that is gone are left to whoever uploaded them", async () => {
  const meeting = await hq.call("POST", "/ingest/meeting", {
    as: "ana",
    body: { title: "Sync", transcript: "Hello", channelId: "no-such-channel" },
  });
  assert.equal(meeting.status, 200);
  const open = async (as, id) =>
    (await hq.call("GET", `/blobs/${id}`, { as })).status;
  const stored = await hq.db.queryOne(
    "SELECT channel_id FROM blob_objects WHERE category = 'meeting'",
  );
  assert.equal(stored.channel_id, "bugs");

  await hq.db.upsertChannel({ id: "old", name: "old" });
  const chat = await upload("ana", { channelId: "old" });
  const notes = await upload("ana", { channelId: "old", category: "document" });
  await hq.call("POST", "/workspace/changes", {
    as: "ana",
    body: { change: { collection: "channels", key: "old", op: "delete" } },
  });
  assert.equal(await open("ana", chat.id), 404, "deleted with its channel");
  assert.equal(await open("ana", notes.id), 200);
  assert.equal(await open("ben", notes.id), 404);
});
