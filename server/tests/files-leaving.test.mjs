import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

/* What becomes of files when Zed is removed. Ana is an admin and Ben is not. */

let hq;
let answers = [];
before(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  hq = await startServer();
});
after(async () => {
  await hq.close();
  delete process.env.ANTHROPIC_API_KEY;
});
beforeEach(async () => {
  answers = [];
  await clearFiles(hq.db);
  for (const table of ["notices", "marks", "chats", "comments"])
    await hq.db.exec(`DELETE FROM hq_file_${table}`);
  await hq.db.exec("DELETE FROM removed_people");
  await hq.db.upsertUser({
    ...(await person("ben")),
    id: "zed",
    name: "Zed",
    handle: "@zed",
    email: "zed@x.test",
  });
  hq.tokens.zed = (await hq.db.createAuthSession("zed")).token;
});

const person = async (id) =>
  (await hq.db.loadWorkspaceSnapshot()).people.find((p) => p.id === id);
const done = async (method, route, as, body) => {
  const res = await hq.call(method, `/files${route}`, { as, body });
  assert.equal(res.status, 200, `${method} ${route}: ${res.body?.error}`);
  return res.body;
};
const create = async (as, input) => (await done("POST", "", as, input)).file.id;
const get = async (as, id) => (await done("GET", `/${id}`, as)).file;
const inbox = async (as) => (await done("GET", "/inbox", as)).notices;
const removeZed = async () => {
  const res = await hq.call("POST", "/workspace/changes", {
    as: "ana",
    body: {
      change: {
        id: `leave-${process.pid}-${Math.random()}`,
        collection: "people",
        key: "zed",
        op: "delete",
      },
    },
  });
  assert.equal(res.status, 200, res.body?.error);
};
const rowsOf = async (table, column = "user_id") =>
  (await hq.db.queryAll(`SELECT * FROM ${table} WHERE ${column} = 'zed'`))
    .length;

test("their files, words and history stay", async () => {
  const plan = await create("zed", { title: "Plan", markdown: "Zed wrote it" });
  const secret = await create("zed", { title: "Secret", access: "private" });
  await done("POST", `/${plan}/comments`, "zed", { text: "Look here" });
  await removeZed();

  assert.equal((await get("ben", plan)).ownerId, "zed");
  const { comments } = await done("GET", `/${plan}/comments`, "ben");
  assert.deepEqual(
    comments.map((c) => [c.authorId, c.body]),
    [["zed", "Look here"]],
  );
  const { versions } = await done("GET", `/${plan}/history`, "ben");
  assert.deepEqual(versions.at(-1).authors, ["zed"]);
  // What only they could open is an admin's to see and to pass on.
  assert.equal(
    (await hq.call("GET", `/files/${secret}`, { as: "ben" })).status,
    404,
  );
  assert.equal((await get("ana", secret)).onlyAsAdmin, true);
  await done("POST", `/${secret}/people`, "ana", { ownerId: "ben" });
  assert.equal((await get("ben", secret)).role, "owner");
  const { people } = await done("GET", `/${secret}/people`, "ben");
  assert.deepEqual(people, [{ personId: "ben", role: "owner" }]);
});

test("what was theirs alone goes", async () => {
  const id = await create("ben", { title: "Shared", access: "private" });
  await done("POST", `/${id}/people`, "ben", { people: { zed: "editor" } });
  await done("POST", `/${id}/star`, "zed", { on: true });
  await hq.db.exec(
    "INSERT INTO hq_file_chats (file_id, user_id, messages_json, updated_at) VALUES (?, 'zed', '[]', '')",
    [id],
  );
  assert.equal(await rowsOf("hq_file_notices"), 1);
  await removeZed();
  for (const table of ["members", "marks", "chats", "notices"])
    assert.equal(await rowsOf(`hq_file_${table}`), 0, table);
  const { people } = await done("GET", `/${id}/people`, "ben");
  assert.deepEqual(
    people.map((p) => p.personId),
    ["ben"],
  );
});

test("nobody is told anything for them any more", async () => {
  const id = await create("zed", { title: "Plan" });
  await done("POST", `/${id}/comments`, "zed", { text: "First" });
  await removeZed();
  // The owner of the file, and in the thread.
  await done("POST", `/${id}/comments`, "ben", { text: "Hello @zed" });
  assert.equal(await rowsOf("hq_file_notices"), 0);
});

test("who waits for their answer is asked for again, now to the admins", async () => {
  const id = await create("zed", { title: "Secret", access: "private" });
  await done("POST", `/${id}/request`, "ben", { message: "Please" });
  assert.deepEqual(await inbox("ana"), []);
  await removeZed();
  const [asked] = await inbox("ana");
  assert.equal(asked.kind, "request");
  assert.equal(asked.fromId, "ben");
  assert.equal(asked.detail.message, "Please");

  // And whoever asks only later.
  const other = await hq.server.files.tree.create("zed", {
    title: "Other",
    access: "private",
  });
  await done("POST", `/${other}/request`, "ben", { message: "This too" });
  assert.equal((await inbox("ana")).length, 2);
  assert.equal(await rowsOf("hq_file_notices"), 0);
});

test("a request that every admin got does not come a second time", async () => {
  const id = await create("ana", { title: "Secret", access: "private" });
  // It belongs to HQ itself, so all admins are asked.
  await hq.db.exec("UPDATE hq_files SET owner_id = 'hq' WHERE id = ?", [id]);
  await hq.db.exec("UPDATE users SET permissions_json = ? WHERE id = 'zed'", [
    JSON.stringify(["admin"]),
  ]);
  await done("POST", `/${id}/request`, "ben", { message: "Please" });
  assert.equal(await rowsOf("hq_file_notices"), 1);
  await removeZed();
  assert.equal((await inbox("ana")).length, 1);
});

test("a request reaches whoever they gave the file to since", async () => {
  const id = await create("zed", { title: "Secret", access: "private" });
  await done("POST", `/${id}/request`, "ben", { message: "Please" });
  await done("POST", `/${id}/people`, "zed", { ownerId: "ana" });
  assert.deepEqual(
    (await inbox("ana")).filter((n) => n.kind === "request"),
    [],
  );
  await removeZed();
  const [asked, ...more] = (await inbox("ana")).filter(
    (n) => n.kind === "request",
  );
  assert.equal(asked.fromId, "ben");
  assert.deepEqual(more, []);
});

test("what they asked for is off the inbox of others", async () => {
  const id = await create("ben", { title: "Secret", access: "private" });
  await done("POST", `/${id}/request`, "zed", { message: "Please" });
  assert.equal((await inbox("ben")).length, 1);
  await removeZed();
  assert.deepEqual(await inbox("ben"), []);
});

test("they leave the files they have open, also their own", async () => {
  const id = await create("zed", { title: "Plan" });
  const here = async (as) =>
    (
      await done("POST", `/${id}/presence`, as, { clientId: `tab-${as}` })
    ).others.map((o) => o.userId);
  await here("zed");
  assert.deepEqual(await here("ben"), ["zed"]);
  const heard = await hq.listen("ben");
  const theirs = await hq.listen("zed");
  await removeZed();
  assert.deepEqual(await here("ben"), []);
  assert.match(
    await heard.stop(),
    /file_presence\ndata: .*tab-zed.*"leaving":true/,
  );
  assert.equal(theirs.hasEnded(), true);
  await theirs.stop();
  assert.equal(
    (await hq.call("GET", `/files/${id}`, { as: "zed" })).status,
    401,
  );
});

test("an address for a film stops working", async () => {
  const film = await fetch(`${hq.base}/files/upload?name=a.mp4`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hq.tokens.zed}` },
    body: "film",
  }).then((r) => r.json());
  const { playing } = hq.server.files;
  const ticket = await playing.ticket("zed", film.file.id);
  assert.equal((await playing.read(ticket)).status, 200);
  await removeZed();
  await assert.rejects(playing.read(ticket), /has ended/);
});

test("an agent stops working for them", async () => {
  const id = await create("zed", { title: "Plan", markdown: "As it was" });
  const real = globalThis.fetch;
  let asked;
  const isAsked = new Promise((r) => {
    asked = r;
  });
  globalThis.fetch = (url, init) => {
    if (String(url).startsWith("http://127.0.0.1")) return real(url, init);
    asked();
    return new Promise((answer) => answers.push(answer));
  };
  try {
    await done("POST", `/${id}/agent`, "zed", { message: "Rewrite it" });
    await isAsked;
    await removeZed();
    assert.equal(await rowsOf("hq_file_chats"), 0);
    for (const answer of answers) answer(new Response("", { status: 500 }));
    await hq.server.files.chats.idle();
    assert.equal(await rowsOf("hq_file_chats"), 0);
    assert.equal(await hq.server.files.pages.markdown(id), "As it was");
  } finally {
    globalThis.fetch = real;
  }
});
