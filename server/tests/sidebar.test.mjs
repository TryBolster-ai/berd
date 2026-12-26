import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { ensureAdmin } from "../auth/permissions.mjs";
import { startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
  await hq.db.exec("DELETE FROM sidebar_items");
  await hq.db.exec("UPDATE users SET permissions_json = NULL WHERE id = 'ben'");
});
after(() => hq.close());

let count = 0;
const change = (as, body) =>
  hq.call("POST", "/workspace/changes", {
    as,
    body: { change: { id: `s-${process.pid}-${count++}`, ...body } },
  });
const seen = async (as) =>
  (await hq.call("GET", "/workspace", { as })).body.workspace;
const item = (as, key, value) =>
  change(as, { collection: "sidebarItems", key, op: "create", value });
const jira = {
  kind: "link",
  title: "Jira",
  url: "https://acme.atlassian.net/",
  appId: "jira",
  position: 6000,
};
const permit = (as, person, add, remove = []) =>
  change(as, {
    collection: "people",
    key: person,
    op: "update",
    lists: { permissions: { add, remove } },
  });
const has = async (id) =>
  (await seen("ana")).people.find((p) => p.id === id).permissions;

test("the first person is admin, and new people may only build mods", async () => {
  assert.ok((await has("ana")).includes("admin"));
  assert.deepEqual(await has("ben"), ["mods.build"]);
});

test("only people with the permission change what everyone sees", async () => {
  assert.equal((await item("ben", "link-1", jira)).status, 409);
  const arrange = (as) =>
    change(as, {
      collection: "channels",
      key: "bugs",
      op: "update",
      set: { position: 3 },
    });
  assert.equal((await arrange("ben")).status, 409);
  assert.equal((await item("ana", "link-1", jira)).status, 200);
  assert.equal((await permit("ana", "ben", ["sidebar"])).status, 200);
  assert.equal((await arrange("ben")).status, 200);
  const { sidebarItems, channels } = await seen("ben");
  assert.deepEqual(sidebarItems, [
    { id: "link-1", ...jira, hidden: false, ownerId: "ana" },
  ]);
  assert.equal(channels.find((c) => c.id === "bugs").position, 3);
});

test("a sidebar address can only be a website, and stays what it was", async () => {
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,x",
    "https://bank.test@evil.test/",
    undefined,
  ])
    assert.equal((await item("ana", "bad", { ...jira, url })).status, 409);
  assert.equal((await item("ana", "bad", { kind: "script" })).status, 409);
  await change("ana", {
    collection: "sidebarItems",
    key: "link-1",
    op: "update",
    set: { url: "javascript:alert(1)", title: "Board" },
  });
  const [link] = (await seen("ben")).sidebarItems;
  assert.equal(link.url, jira.url);
  assert.equal(link.title, "Board");
});

test("two people can be the first to change the same item, and both changes stay", async () => {
  const done = await Promise.all([
    item("ana", "files", { kind: "builtin", position: 1 }),
    item("ben", "files", { kind: "builtin", hidden: true }),
    item("ana", "myday", { kind: "builtin", title: "Today" }),
  ]);
  assert.deepEqual(
    done.map((r) => r.status),
    [200, 200, 200],
  );
  const stored = (await seen("ana")).sidebarItems;
  const only = (id) => stored.filter((i) => i.id === id);
  assert.deepEqual(only("files"), [
    { id: "files", kind: "builtin", title: "", position: 1, hidden: true },
  ]);
  // Renamed and never moved, so it has no place of its own.
  assert.equal(only("myday")[0].position, null);
});

test("a channel's place cannot be taken away without the permission either", async () => {
  const place = (as, position) =>
    change(as, {
      collection: "channels",
      key: "bugs",
      op: "update",
      set: { position },
    });
  await permit("ana", "ben", [], ["sidebar"]);
  assert.equal((await place("ana", 5)).status, 200);
  assert.equal((await place("ben", null)).status, 409);
  // Sending the place it has already is no move.
  assert.equal((await place("ben", 5)).status, 200);
  const { channels } = await seen("ben");
  assert.equal(channels.find((c) => c.id === "bugs").position, 5);
});

test("only an admin removes people", async () => {
  const add = await change("ben", {
    collection: "people",
    key: "kim",
    op: "create",
    value: { name: "Kim", handle: "@kim" },
  });
  assert.equal(add.status, 200);
  const remove = (as, op = "delete") =>
    change(as, { collection: "people", key: "kim", op });
  assert.equal((await remove("ben")).status, 409);
  await remove("ben", ["delete"]);
  assert.ok((await seen("ana")).people.some((p) => p.id === "kim"));
  assert.equal((await remove("ana")).status, 200);
});

test("the first admin is whoever joined first, also when old saves lost the day", async () => {
  const { db } = hq;
  const before = await db.queryAll("SELECT * FROM users");
  try {
    const same = "2026-05-01T00:00:00.000Z";
    await db.exec("UPDATE users SET permissions_json = NULL, created_at = ?", [
      same,
    ]);
    await db.exec(
      `INSERT INTO sso_identities (provider, subject, user_id, email, last_login_at, created_at)
       VALUES ('google', 'first', 'ben', 'ben@x.test', ?, '2026-04-01T00:00:00.000Z')`,
      [same],
    );
    await ensureAdmin(db);
    assert.deepEqual(await has("ben"), ["admin", "mods.build"]);
    assert.ok(!(await has("ana")).includes("admin"));
  } finally {
    await db.exec("DELETE FROM sso_identities WHERE subject = 'first'");
    for (const { id, permissions_json, created_at } of before)
      await db.exec(
        "UPDATE users SET permissions_json = ?, created_at = ? WHERE id = ?",
        [permissions_json, created_at, id],
      );
  }
});

test("nobody gives themselves permissions", async () => {
  assert.equal((await permit("ben", "ben", ["admin"])).status, 409);
  const made = await change("ben", {
    collection: "people",
    key: "eve",
    op: "create",
    value: { name: "Eve", handle: "@eve", permissions: ["admin"] },
  });
  assert.equal(made.status, 200);
  assert.deepEqual(await has("eve"), ["mods.build"]);
  await change("ben", {
    collection: "people",
    key: "ben",
    op: "update",
    set: { permissions: ["admin"] },
  });
  assert.ok(!(await has("ben")).includes("admin"));
  await change("ana", { collection: "people", key: "eve", op: "delete" });
});

test("only an admin decides who can sign in", async () => {
  const body = { allowedDomains: ["bolsterbuilt.com"] };
  const save = (as) => hq.call("PUT", "/auth/google/config", { as, body });
  assert.equal((await save("ben")).status, 403);
  assert.equal((await save("ana")).status, 200);
});

test("there is always an admin, and only admins remove one", async () => {
  const removeAna = (as) =>
    change(as, { collection: "people", key: "ana", op: "delete" });
  assert.equal((await removeAna("ben")).status, 409);
  assert.equal((await permit("ana", "ana", [], ["admin"])).status, 409);
  assert.equal((await removeAna("ana")).status, 409);
  await permit("ana", "ben", ["admin"]);
  const both = await Promise.all([
    permit("ana", "ana", [], ["admin"]),
    permit("ben", "ben", [], ["admin"]),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  // The next test file finds Ana as the admin again, as on a new database.
  await permit(both[0].status === 200 ? "ben" : "ana", "ana", ["admin"]);
  await permit("ana", "ben", [], ["admin"]);
});
