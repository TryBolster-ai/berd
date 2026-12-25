import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";
import { standInModel } from "./standInModel.mjs";

/* An agent answers what it is asked where it is asked, or HQ says why it does not. */

let hq;
let model;
let count = 0;

const addAgent = (id, members) =>
  hq.db.exec(
    `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json, status, unread, task, pos_x, pos_y)
     VALUES (?, ?, ?, 'Claude Code', ?, ?, 'idle', 0, 'Launches', 0, 0)
     ON CONFLICT(id) DO UPDATE SET is_private = excluded.is_private, member_ids_json = excluded.member_ids_json`,
    [id, `@${id}`, id, members ? 1 : 0, JSON.stringify(members ?? [])],
  );

before(async () => {
  hq = await startServer();
  model = standInModel();
  await addAgent("coo", null);
  await addAgent("finance", ["ana"]);
  await hq.db.upsertChannel({
    ...(await hq.db.getChannel("bugs")),
    id: "pair",
    name: "pair",
    private: true,
    memberIds: ["ana", "ben"],
  });
});
after(async () => {
  model.leave();
  await hq.close();
});
beforeEach(async () => {
  model.forget();
  await hq.db.exec("DELETE FROM messages");
  await hq.db.exec("DELETE FROM tasks");
});

const write = async (threadKey, text, { as = "ana", ...more } = {}) => {
  const id = `m${++count}`;
  const message = { id, text, ...more };
  const res = await hq.call("POST", "/messages", {
    as,
    body: { threadKey, message },
  });
  assert.equal(res.status, 200);
  return id;
};
const reply = async (messageId, text, { as = "ana" } = {}) => {
  const id = `r${++count}`;
  await hq.call("POST", `/messages/${messageId}/replies`, {
    as,
    body: { reply: { id, text } },
  });
  return id;
};
/** Every line of the answer. */
const ask = async (agentId, body, { as = "ana", signal } = {}) => {
  const res = await fetch(`${hq.base}/agents/${agentId}/answer`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
    body: JSON.stringify(body),
    signal,
  });
  assert.equal(res.status, 200);
  return (await res.text()).trim().split("\n").map(JSON.parse);
};
const messagesIn = async (threadKey) =>
  (
    await hq.db.queryAll(
      "SELECT * FROM messages WHERE thread_key = ? ORDER BY sort_order",
      [threadKey],
    )
  ).map((m) => ({
    author: m.author,
    text: m.body,
    replies: JSON.parse(m.replies_json),
  }));
const sent = (i = 0) => JSON.stringify(model.requests[i]);
const said = (lines) =>
  lines
    .filter((l) => l.text)
    .map((l) => l.text)
    .join("");

test("an agent answers in the channel, for everyone, knowing what was said", async () => {
  await write("bugs", "The launch moved to March 3", { as: "ben" });
  const messageId = await write("bugs", "@coo what day is it?");
  const ben = await hq.listen("ben");
  model.answers = ["It is Thursday."];
  const lines = await ask("coo", {
    threadKey: "bugs",
    messageId,
    timeZone: "America/Edmonton",
  });
  assert.equal(said(lines), "It is Thursday.");
  assert.equal(lines.at(-1).answered, true);
  assert.equal(lines.at(-1).message.text, "It is Thursday.");

  const last = (await messagesIn("bugs")).at(-1);
  assert.deepEqual([last.author, last.text], ["@coo", "It is Thursday."]);
  // The answer does not wait until the others are told that it stopped writing.
  await ben.until(/"userName":"@coo","isTyping":false/);
  const events = await ben.stop();
  assert.match(events, /message_created[\s\S]*It is Thursday\./);
  // Others see that it is writing, and that it stopped.
  assert.match(events, /"userName":"@coo","isTyping":true/);
  assert.match(events, /"userName":"@coo","isTyping":false/);

  assert.match(sent(), /The launch moved to March 3/);
  assert.match(sent(), /ana asks you:\\n@coo what day is it\?/);
  const today = new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeZone: "America/Edmonton",
  }).format(new Date());
  assert.ok(sent().includes(today));
  assert.ok(sent().includes("America/Edmonton"));
});

test("in a thread it reads the thread and answers there", async () => {
  await write("bugs", "Something before");
  const root = await write("bugs", "Checkout is broken", { as: "ben" });
  await reply(root, "Only on Safari", { as: "ben" });
  const question = await reply(root, "@coo who should look at it?");
  await reply(root, "Written after the question");
  model.answers = ["Ben, as he saw it."];
  await ask("coo", { threadKey: "bugs", messageId: root, replyId: question });
  for (const words of ["Something before", "Checkout is broken", "Safari"])
    assert.ok(sent().includes(words), words);
  assert.ok(!sent().includes("Written after the question"));
  const thread = (await messagesIn("bugs")).at(-1);
  assert.equal(thread.replies.length, 4);
  assert.equal(thread.replies.at(-1).text, "Ben, as he saw it.");
  assert.equal(thread.replies.at(-1).isAgent, true);
});

test("it knows what it answered while the next question was already there", async () => {
  const first = await write("bugs", "@coo what is 5 and 5?");
  const second = await write("bugs", "and times three?");
  model.answers = ["Ten.", "Thirty."];
  await ask("coo", { threadKey: "bugs", messageId: first });
  assert.doesNotMatch(sent(0), /times three/);
  await ask("coo", { threadKey: "bugs", messageId: second });
  assert.match(sent(1), /@coo \(you\)[^:]*:\d+ [AP]M\]: Ten\./);
});

test("a name finds what that person wrote", async () => {
  await write("bugs", "The video is late", { as: "ben" });
  const messageId = await write("bugs", "@coo what is he working on?");
  model.answers = ["[[messages: ben]]", "The video."];
  await ask("coo", { threadKey: "bugs", messageId });
  assert.match(sent(1), /#bugs ben: The video is late/);
});

test("someone can have it answer what another person wrote", async () => {
  const messageId = await write("bugs", "The export is empty", { as: "ben" });
  await reply(messageId, "Since Monday", { as: "ben" });
  model.answers = ["I would look at the date filter."];
  const last = (
    await ask("coo", { threadKey: "bugs", messageId, inThread: true })
  ).at(-1);
  assert.equal(last.msgId, messageId);
  assert.match(
    sent(),
    /ana asks you to answer this message of ben:\\nThe export/,
  );
  assert.match(sent(), /Since Monday/);
});

test("without an AI account it says so, and posts nothing", async () => {
  const messageId = await write("bugs", "@coo hello");
  const key = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const last = (await ask("coo", { threadKey: "bugs", messageId })).at(-1);
    assert.match(last.error, /No AI account is connected/);
    assert.equal(last.needsAi, true);

    // An app from before gets the reason as the answer, as it would make one up.
    const old = await fetch(`${hq.base}/agent-plugins/turn/stream`, {
      method: "POST",
      headers: { Authorization: `Bearer ${hq.tokens.ana}` },
      body: JSON.stringify({ agentId: "coo", threadKey: "bugs", prompt: "Hi" }),
    });
    assert.match(
      await old.text(),
      /event: done\ndata: .*"live":true.*"text":"No AI account is connected/,
    );
  } finally {
    process.env.ANTHROPIC_API_KEY = key;
  }
  assert.equal((await messagesIn("bugs")).length, 1);
});

test("when the AI company refuses, whoever asked reads its reason", async () => {
  const messageId = await write("bugs", "@coo hello");
  const realFetch = globalThis.fetch;
  const failing = (status, message) => {
    globalThis.fetch = async (url, init) =>
      String(url).startsWith("http://127.0.0.1")
        ? realFetch(url, init)
        : new Response(JSON.stringify({ error: { message } }), { status });
  };
  try {
    failing(400, "Your credit balance is too low");
    const refused = (await ask("coo", { threadKey: "bugs", messageId })).at(-1);
    assert.match(refused.error, /: Your credit balance is too low$/);
    assert.equal(refused.needsAi, false);
    failing(529, "Overloaded");
    const busy = (await ask("coo", { threadKey: "bugs", messageId })).at(-1);
    assert.match(busy.error, /too busy right now/);
    failing(401, "Incorrect API key provided: sk-ab***yz");
    const noKey = (await ask("coo", { threadKey: "bugs", messageId })).at(-1);
    assert.match(noKey.error, /did not accept its key/);
    assert.doesNotMatch(noKey.error, /sk-ab/);
    // HQ looks at the key again after that, and the answer does not wait for it. It is
    // over once this one had its turn, or it would take an answer of the next test.
    await hq.server.modelCatalog.recheck("anthropic");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal((await messagesIn("bugs")).length, 1);
});

test("it looks something up, and goes on with what it finds", async () => {
  await hq.db.upsertTask({
    id: "t1",
    title: "Fix the kestrel import",
    status: "in_progress",
    assigneeId: "ben",
    channelId: "bugs",
  });
  const messageId = await write("bugs", "@coo what is open?");
  model.answers = [
    "Let me look.\n[[tasks]]",
    "One: the kestrel import, with Ben.",
  ];
  const lines = await ask("coo", { threadKey: "bugs", messageId });
  assert.match(sent(1), /Fix the kestrel import: in progress, for ben/);
  // What it wrote before looking does not count, and nobody sees how it looks.
  const again = lines.findIndex((l) => l.again);
  assert.ok(again > 0);
  assert.equal(said(lines.slice(again)), "One: the kestrel import, with Ben.");
  assert.doesNotMatch(JSON.stringify(lines), /\[\[/);
  assert.equal(
    (await messagesIn("bugs")).at(-1).text,
    "One: the kestrel import, with Ben.",
  );
});

test("an agent that only wants to look things up still ends", async () => {
  const messageId = await write("bugs", "@coo what is open?");
  model.answers = Array.from({ length: 9 }, () => "[[tasks]]");
  const last = (await ask("coo", { threadKey: "bugs", messageId })).at(-1);
  assert.match(last.error, /did not come to an answer/);
  assert.equal(model.requests.length, 5);
});

test("what it finds is only what all who read the answer may open", async () => {
  await write("secret", "The falcon plan is secret");
  await write("pair", "The falcon plan is ours");
  await write("bugs", "The falcon plan is for all");
  await write("dm:person:ana:ben", "The falcon plan is between us");
  for (const channelId of ["secret", "pair", "bugs"])
    await hq.db.upsertTask({
      id: `t-${channelId}`,
      title: `Task of ${channelId}`,
      status: "todo",
      assigneeId: "ana",
      channelId,
    });
  const look = async (threadKey, as = "ana") => {
    model.forget();
    const messageId = await write(threadKey, "@coo look", { as });
    model.answers = ["[[messages: falcon plan]]\n[[tasks]]", "Done"];
    await ask("coo", { threadKey, messageId }, { as });
    const found = model.requests[1].messages.map((m) =>
      JSON.stringify(m.content),
    );
    return ["secret", "pair", "bugs"].filter((id) =>
      found.at(-1).includes(`Task of ${id}`),
    );
  };
  assert.deepEqual(await look("bugs"), ["bugs"]);
  assert.doesNotMatch(sent(1), /is secret|is ours|between us/);
  assert.match(sent(1), /is for all/);
  assert.deepEqual(await look("pair"), ["pair", "bugs"]);
  assert.doesNotMatch(sent(1), /is secret|between us/);
  // Alone with an agent it may use all that this person may read.
  assert.deepEqual(await look("dm:to-agent:coo:ana"), [
    "secret",
    "pair",
    "bugs",
  ]);
  // The names of private places and agents stay out of an open channel too.
  await look("bugs");
  assert.doesNotMatch(sent(0), /#secret|#pair|@finance/);
});

test("nobody asks an agent, or in a conversation, that they may not open", async () => {
  const messageId = await write("secret", "Hi");
  for (const [agentId, threadKey, as] of [
    ["coo", "secret", "ben"],
    ["coo", "dm:to-agent:coo:ana", "ben"],
    ["finance", "bugs", "ben"],
    ["nobody", "bugs", "ana"],
  ]) {
    const [line] = await ask(agentId, { threadKey, messageId }, { as });
    assert.match(line.error, /does not exist/);
  }
  // A message of another conversation is none of this one.
  assert.deepEqual(await ask("coo", { threadKey: "bugs", messageId }), [
    { done: true, answered: false },
  ]);
  assert.equal(model.requests.length, 0);
  const out = await fetch(`${hq.base}/agents/coo/answer`, {
    method: "POST",
    body: "{}",
  });
  assert.equal(out.status, 401);
});

test("an answer comes also when whoever asked has left", async () => {
  const messageId = await write("bugs", "@coo think about it");
  const leave = new AbortController();
  model.answers = [
    async () => {
      leave.abort();
      await new Promise((r) => setTimeout(r, 30));
      return "Here it is.";
    },
  ];
  await assert.rejects(
    ask("coo", { threadKey: "bugs", messageId }, { signal: leave.signal }),
  );
  for (let i = 0; i < 50 && (await messagesIn("bugs")).length < 2; i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.equal((await messagesIn("bugs")).at(-1).text, "Here it is.");
});

test("a question that was taken back gets no answer", async () => {
  const messageId = await write("bugs", "@coo never mind");
  model.answers = [
    async () => {
      await hq.call("DELETE", `/messages/${messageId}`, { as: "ana" });
      return "About that…";
    },
  ];
  const lines = await ask("coo", { threadKey: "bugs", messageId });
  assert.deepEqual(lines.at(-1), { done: true, answered: false });
  assert.deepEqual(await messagesIn("bugs"), []);
});

test("it stays quiet about what was not meant for it, and only then", async () => {
  const messageId = await write("bugs", "ok thanks");
  model.answers = ["[[quiet]]"];
  const body = { threadKey: "bugs", messageId, addressed: false };
  assert.deepEqual((await ask("coo", body)).at(-1), {
    done: true,
    answered: false,
  });
  assert.match(sent(), /ana now writes:\\nok thanks/);
  model.answers = ["You are welcome."];
  assert.equal((await ask("coo", body)).at(-1).answered, true);
  assert.equal((await messagesIn("bugs")).length, 2);
});

test("replies that the app once made up are not taken for its own", async () => {
  const canned =
    "Got it — running via oi-kit (Goose) and syncing updates back to channel memory.";
  await write("bugs", canned, { isAgent: true, author: "@coo", badge: "COO" });
  await write("bugs", "A real answer", {
    isAgent: true,
    author: "@coo",
    badge: "COO",
  });
  const messageId = await write("bugs", "@coo hello");
  model.answers = ["Hi"];
  await ask("coo", { threadKey: "bugs", messageId });
  assert.doesNotMatch(sent(), /syncing updates/);
  assert.match(sent(), /@coo \(you\).*A real answer/);
});

test("it sees the pictures of this conversation, and no others", async () => {
  const upload = async (channelId, contentBase64) =>
    (
      await hq.call("POST", "/blobs", {
        as: "ana",
        body: {
          filename: "a.png",
          mimeType: "image/png",
          contentBase64,
          category: "chat",
          channelId,
        },
      })
    ).body.blob.id;
  const here = await upload("bugs", "aGVyZQ==");
  const secret = await upload("secret", "c2VjcmV0");
  const messageId = await write(
    "bugs",
    `@coo what is this? ![a](brain-blob://${here}) ![b](brain-blob://${secret})`,
  );
  model.answers = ["A cat"];
  await ask("coo", { threadKey: "bugs", messageId });
  assert.match(sent(), /aGVyZQ==/);
  assert.doesNotMatch(sent(), /c2VjcmV0/);
});
