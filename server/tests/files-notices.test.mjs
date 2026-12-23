import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createNotices } from "../files/notices.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

let hq;
let told;
/** The inbox by itself, so that it can be asked what the server does not yet. */
let inbox;
before(async () => {
  hq = await startServer();
  // Ana is an admin, who can open everything, so more people are needed.
  for (const id of ["cleo", "dev"]) {
    await hq.db.upsertUser({ id, name: id, handle: `@${id}` });
    hq.tokens[id] = (await hq.db.createAuthSession(id)).token;
  }
  inbox = createNotices({
    db: hq.db,
    lookup: hq.server.files.lookup,
    now: () => new Date().toISOString(),
    broadcast: (_event, data, to) =>
      told.push([data.kind, ["ana", "ben", "cleo", "dev"].filter(to)]),
  });
});
after(() => hq.close());
beforeEach(async () => {
  told = [];
  await clearFiles(hq.db);
  for (const table of ["hq_file_notices", "hq_file_comments"])
    await hq.db.exec(`DELETE FROM ${table}`);
});

const files = (method, route, as, body) =>
  hq.call(method, `/files${route}`, { as, body });
const done = async (method, route, as, body) => {
  const res = await files(method, route, as, body);
  assert.equal(res.status, 200, `${method} ${route}: ${res.body?.error}`);
  return res.body;
};
const page = async (input = {}) =>
  (
    await done("POST", "", "ben", {
      kind: "page",
      title: "Pay",
      access: "private",
      ...input,
    })
  ).file;
const share = (id, people) => done("POST", `/${id}/people`, "ben", { people });
const comment = (id, as, input) => done("POST", `/${id}/comments`, as, input);
const noticesOf = (who, kind) =>
  inbox.list(who).then((all) => all.filter((n) => !kind || n.kind === kind));

test("a request waits until it is answered, and other notices until they are seen", async () => {
  const file = await page();
  await done("POST", `/${file.id}/request`, "cleo", { message: "Please" });
  await share(file.id, { dev: "commenter" });
  await comment(file.id, "dev", { text: "Hello" });
  await done("POST", "/inbox", "ben");
  const byKind = Object.fromEntries(
    (await noticesOf("ben")).map((n) => [n.kind, Boolean(n.readAt)]),
  );
  assert.deepEqual(byKind, { request: false, comment: true });
});

test("a request stays in the inbox however much happened since", async () => {
  const file = await page({ access: "public" });
  const secret = await page();
  await done("POST", `/${secret.id}/request`, "cleo", {});
  for (let i = 0; i < 105; i++)
    await inbox.send("dev", file.id, ["ben"], "comment", { text: `${i}` });
  const all = await noticesOf("ben");
  assert.equal(all.length, 100);
  assert.equal(all.at(-1).kind, "request", "newest first, all the same");
});

test("someone named in a thread hears of the answers in it", async () => {
  const file = await page({ access: "public" });
  const { id } = await comment(file.id, "ben", {
    text: "@cleo is this right?",
  });
  await comment(file.id, "dev", { text: "I think so", threadId: id });
  assert.deepEqual((await noticesOf("cleo")).map((n) => n.kind).sort(), [
    "comment",
    "mention",
  ]);
  // Not when they can no longer open it.
  await done("POST", `/${file.id}/people`, "ben", { access: "private" });
  await comment(file.id, "ben", { text: "Good", threadId: id });
  const rows = await hq.db.queryAll(
    "SELECT id FROM hq_file_notices WHERE user_id = 'cleo'",
  );
  assert.equal(rows.length, 2);
});

test("letting someone in answers what they asked", async () => {
  const file = await page();
  await done("POST", `/${file.id}/request`, "cleo", {});
  await share(file.id, { cleo: "viewer" });
  const [request] = await noticesOf("ben", "request");
  assert.ok(request.readAt);
  // Taken off again, they can ask again.
  await share(file.id, { cleo: null });
  await done("POST", `/${file.id}/request`, "cleo", {});
  const waiting = (await noticesOf("ben", "request")).filter((n) => !n.readAt);
  assert.equal(waiting.length, 1);
});

test("a request is over when they can open the file some other way", async () => {
  const file = await page();
  await done("POST", `/${file.id}/request`, "cleo", {});
  await done("POST", `/${file.id}/people`, "ben", {
    access: "public",
    everyone: "viewer",
  });
  const [request] = await noticesOf("ben", "request");
  assert.ok(request.readAt);
});

test("only the one who was asked can turn a request down, and take that back", async () => {
  const file = await page();
  await done("POST", `/${file.id}/request`, "cleo", {});
  const waiting = async () => {
    const [request] = await noticesOf("ben", "request");
    return { id: request.id, open: !request.readAt };
  };
  const { id } = await waiting();
  await inbox.answer("dev", id, true);
  assert.equal((await waiting()).open, true);
  await inbox.answer("ben", id, true);
  assert.equal((await waiting()).open, false);
  await inbox.answer("ben", id, false);
  assert.equal((await waiting()).open, true);
});

test("the inbox says nothing about a file someone can no longer open", async () => {
  const file = await page();
  await share(file.id, { cleo: "viewer" });
  await comment(file.id, "ben", { text: "@cleo the pay" });
  assert.equal((await noticesOf("cleo")).length, 2);
  await share(file.id, { cleo: null });
  assert.deepEqual(await noticesOf("cleo"), []);
});

test("a deleted comment goes from the inbox with its answers", async () => {
  const file = await page({ access: "public" });
  const { id } = await comment(file.id, "cleo", { text: "Wrong file" });
  await comment(file.id, "dev", { text: "Indeed", threadId: id });
  const other = await comment(file.id, "dev", { text: "Another" });
  assert.equal((await noticesOf("ben")).length, 3);
  assert.equal((await noticesOf("cleo")).length, 1);
  await done("DELETE", `/${file.id}/comments/${id}`, "cleo");
  assert.deepEqual(
    (await noticesOf("ben")).map((n) => n.detail.commentId),
    [other.id],
  );
  assert.deepEqual(await noticesOf("cleo"), []);
});

test("someone named in a comment only later still hears of it, once", async () => {
  const file = await page();
  await share(file.id, { cleo: "commenter" });
  const { id } = await comment(file.id, "ben", { text: "Who can look?" });
  const change = (text) =>
    done("PATCH", `/${file.id}/comments/${id}`, "ben", { text });
  await change("@cleo and @dev, can you look? mail@ana");
  await change("@cleo, can you look today?");
  assert.equal((await noticesOf("cleo", "mention")).length, 1);
  assert.equal((await noticesOf("dev")).length, 0, "dev cannot open it");
  assert.equal((await noticesOf("ana")).length, 0);
});

test("people hear at once, and only those it is about", async () => {
  const file = await page();
  await inbox.send("ben", file.id, ["cleo", "ben"], "shared");
  assert.deepEqual(told, [["shared", ["cleo"]]]);
});

test("a comment without words is refused, and only its words name people", async () => {
  const file = await page();
  const empty = await files("POST", `/${file.id}/comments`, "ben", {
    text: "  ",
  });
  assert.equal(empty.status, 400);
  await comment(file.id, "ben", { text: "Hi", mentions: ["ana", "nobody"] });
  assert.deepEqual(await hq.db.queryAll("SELECT id FROM hq_file_notices"), []);
});

test("a request that was turned down stays that way, and can be opened again", async () => {
  const file = await page();
  await done("POST", `/${file.id}/request`, "cleo", {});
  const request = async () => (await done("GET", "/inbox", "ben")).notices[0];
  const { id } = await request();
  await done("POST", "/inbox", "ben", { id, answered: true });
  assert.ok((await request()).readAt);
  await done("POST", "/inbox", "ben", { id, answered: false });
  assert.equal((await request()).readAt, null);
});

test("nobody is sent the words of a file they can no longer open", async () => {
  const file = await page();
  await share(file.id, { cleo: "viewer" });
  await comment(file.id, "ben", { text: "@cleo the pay" });
  await share(file.id, { cleo: null });
  assert.deepEqual((await done("GET", "/inbox", "cleo")).notices, []);
});

test("for a file of HQ itself every admin is asked", async () => {
  const file = await page();
  await hq.db.exec("UPDATE hq_files SET owner_id = 'hq' WHERE id = ?", [
    file.id,
  ]);
  await done("POST", `/${file.id}/request`, "cleo", { message: "Please" });
  const [request] = await noticesOf("ana", "request");
  assert.equal(request.fromId, "cleo");
  assert.equal(request.readAt, null);
  assert.deepEqual(await noticesOf("dev"), []);
});

test("someone who is made the owner hears of it", async () => {
  const file = await page();
  await done("POST", `/${file.id}/people`, "ben", { ownerId: "cleo" });
  assert.deepEqual(
    (await noticesOf("cleo")).map((n) => [n.kind, n.detail]),
    [["shared", { owner: true }]],
  );
});
