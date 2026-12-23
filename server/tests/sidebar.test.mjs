import assert from "node:assert/strict";
import { after, before, test } from "node:test";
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
  assert.deepEqual(sidebarItems, [{ id: "link-1", ...jira, hidden: false }]);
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

test("two people can be the first to move the same item", async () => {
  const files = { kind: "builtin", title: "", position: 1, hidden: false };
  const done = await Promise.all([
    item("ana", "files", files),
    item("ben", "files", { ...files, hidden: true }),
  ]);
  assert.deepEqual(
    done.map((r) => r.status),
    [200, 200],
  );
  const stored = (await seen("ana")).sidebarItems.filter(
    (i) => i.id === "files",
  );
  assert.equal(stored.length, 1);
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
});
