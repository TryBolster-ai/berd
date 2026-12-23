import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

/* What a mod gets of files. Ana is an admin and wrote the mod. Ben uses it. */

let hq;
let mod;
before(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  hq = await startServer();
  await hq.db.exec("DELETE FROM hq_mods");
});
after(async () => {
  await hq.close();
  delete process.env.ANTHROPIC_API_KEY;
});

const SERVER = `
  server.fn("list", () => hq.read("files"));
  server.fn("read", (path) => hq.read("file", { path }));`;
const manifest = (
  permissions = ["read:files", "read:file", "do:saveFile"],
) => ({
  name: "Tool",
  permissions,
  pages: [{ id: "p", title: "P", component: "P" }],
  code: `mod.component("P", () => () => h("p", {}, "Hi"));`,
  serverCode: SERVER,
});
const draft = async (as, permissions) =>
  (await hq.server.mods.saveDraft(as, { manifest: manifest(permissions) }))
    .modId;
/** A mod that runs for everyone, by whoever wrote it. */
const published = async (as) => {
  const id = await draft(as);
  await hq.db.exec(
    `INSERT INTO hq_mod_versions (id, mod_id, manifest_json, published_by, created_at)
     SELECT 'v-' || mod_id, mod_id, manifest_json, owner_id, '' FROM hq_mod_drafts WHERE mod_id = ?`,
    [id],
  );
  await hq.db.exec("DELETE FROM hq_mod_drafts WHERE mod_id = ?", [id]);
  await hq.db.exec(
    "UPDATE hq_mods SET live_version_id = ?, enabled = 1 WHERE id = ?",
    [`v-${id}`, id],
  );
  return id;
};

beforeEach(async () => {
  await clearFiles(hq.db);
  await hq.db.exec("DELETE FROM brain_docs");
  mod ??= await published("ana");
});

const done = async (method, route, as, body) => {
  const res = await hq.call(method, route, { as, body });
  assert.equal(res.status, 200, `${method} ${route}: ${res.body?.error}`);
  return res.body;
};
const create = async (as, input) =>
  (await done("POST", "/files", as, input)).file.id;
const share = (as, id, body) => done("POST", `/files/${id}/people`, as, body);
/** What the mod's page reads while `as` is looking. */
const read = async (as, path, id = mod, more = "") =>
  (
    await done(
      "GET",
      `/mods/${id}/file?path=${encodeURIComponent(path)}${more}`,
      as,
    )
  ).file;
const save = (as, body, id = mod) =>
  hq.call("POST", `/mods/${id}/file`, { as, body });
/** What the mod's code on the server reads, whoever set it off. */
const onServer = async (as, fn, input = null) =>
  (await done("POST", `/mods/${mod}/call`, as, { fn, input })).value;

test("a mod reads what is open to everyone, whoever looks", async () => {
  const id = await create("ben", { title: "Plan", markdown: "We **go**." });
  for (const as of ["ana", "ben"])
    assert.deepEqual(await read(as, id), {
      path: id,
      title: "Plan",
      kind: "page",
      text: "We **go**.",
      updated: new Date().toISOString().slice(0, 10),
    });
  assert.equal(await read("ben", "no-such-file"), null);
});

test("a private file is only for a mod whose author is looking", async () => {
  const id = await create("ana", { title: "Pay", access: "private" });
  await share("ana", id, { people: { ben: "editor" } });
  assert.equal((await read("ana", id)).title, "Pay");
  // Ben may open it himself, but it is Ana's mod that asks.
  assert.equal(await read("ben", id), null);
  assert.equal((await save("ben", { path: id, text: "Mine" })).status, 404);
  assert.equal((await save("ana", { path: id, text: "New" })).status, 200);
  assert.equal((await read("ana", id)).text, "New");
});

test("a file in a private folder is as private as the folder", async () => {
  const folder = await create("ana", {
    kind: "folder",
    title: "HR",
    access: "private",
  });
  const id = await create("ana", { title: "Pay", parentId: folder });
  await share("ana", folder, { people: { ben: "viewer" } });
  assert.equal((await read("ana", id)).title, "Pay");
  assert.equal(await read("ben", id), null);
});

test("an admin's mod never gets what they see only as an admin", async () => {
  const id = await create("ben", { title: "Mine", access: "private" });
  assert.equal(await read("ana", id), null);
  assert.equal((await save("ana", { path: id, text: "x" })).status, 404);
  // Until Ben lets her in.
  await share("ben", id, { people: { ana: "viewer" } });
  assert.equal((await read("ana", id)).title, "Mine");
});

test("what is in the trash is gone for mods, also with its folder", async () => {
  const folder = await create("ana", { kind: "folder", title: "Old" });
  const inside = await create("ana", { title: "Inside", parentId: folder });
  const alone = await create("ana", { title: "Alone" });
  for (const id of [folder, alone])
    await done("POST", `/files/${id}/trash`, "ana");
  for (const id of [inside, alone]) {
    assert.equal(await read("ana", id), null);
    assert.equal((await save("ana", { path: id, text: "x" })).status, 404);
  }
  assert.deepEqual(await onServer("ana", "list"), []);
});

test("code on the server gets only what is open to everyone", async () => {
  const open = await create("ana", { title: "Plan", markdown: "Go" });
  const secret = await create("ana", { title: "Pay", access: "private" });
  await create("ben", { title: "Mine", access: "private" });
  const folder = await create("ana", { kind: "folder", title: "Folder" });
  const inside = await create("ana", { title: "Inside", parentId: folder });
  // Also when the mod's own author set it off.
  for (const as of ["ana", "ben"]) {
    assert.deepEqual(
      (await onServer(as, "list")).map((f) => f.path).sort(),
      [open, inside].sort(),
    );
    assert.equal((await onServer(as, "read", open)).text, "Go");
    assert.equal(await onServer(as, "read", secret), null);
  }
});

test("a draft is its author's, and nobody else can run it", async () => {
  const mine = await draft("ben");
  const id = await create("ben", { title: "Mine", access: "private" });
  assert.equal((await read("ben", id, mine, "&draft=1")).title, "Mine");
  const other = await hq.call("GET", `/mods/${mine}/file?path=${id}&draft=1`, {
    as: "ana",
  });
  assert.equal(other.status, 404);
});

test("a mod that names a file by its path in the company brain keeps working", async () => {
  const id = await create("ana", { title: "Deploy", markdown: "Press go." });
  const secret = await create("ana", { title: "Pay", access: "private" });
  const path = "eng/how/deploy.md";
  // Two brains with the same path, of which one is private.
  for (const [file, repo] of [
    [secret, "closed"],
    [id, "open"],
  ]) {
    await hq.db.exec(
      `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, member_ids_json)
       VALUES (?, ?, 'v', '', 'main', '', '', 1, ?, '[]') ON CONFLICT(id) DO UPDATE SET is_private = excluded.is_private`,
      [repo, `co/${repo}`, repo === "closed" ? 1 : 0],
    );
    await hq.db.exec(
      "UPDATE hq_files SET brain_repo_id = ?, brain_path = ? WHERE id = ?",
      [repo, path, file],
    );
  }
  await hq.db.exec(
    `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, summary, git_commit)
     VALUES (?, 'open', 'Deploy', '', '', '', 'Press go.', '')`,
    [path],
  );
  assert.deepEqual(
    (await onServer("ben", "list")).map((f) => [f.path, f.title, f.summary]),
    [[path, "Deploy", "Press go."]],
  );
  assert.equal((await read("ben", path)).text, "Press go.");
  assert.equal((await save("ben", { path, title: "Ship it" })).status, 200);
  assert.equal((await read("ben", id)).title, "Ship it");
});

test("a mod writes pages as the person who used it", async () => {
  const { status, body } = await save("ben", { title: "Notes", text: "One" });
  assert.equal(status, 200);
  assert.equal(body.file.ownerId, "ben");
  assert.equal(body.file.everyone, "editor");
  assert.equal((await save("ben", { text: "No title" })).status, 400);
  const { id } = body.file;
  await save("ana", { path: id, text: "Two" });
  const changed = await read("ben", id);
  assert.deepEqual([changed.title, changed.text], ["Notes", "Two"]);
  // One that everyone may only look at.
  await share("ben", id, { access: "public", everyone: "viewer" });
  const theirs = await create("ana", { title: "Rules", access: "public" });
  await share("ana", theirs, { everyone: "viewer" });
  assert.equal((await save("ben", { path: theirs, text: "x" })).status, 403);
  // Only pages have a text that can be replaced.
  const table = await create("ana", { kind: "database", title: "Jobs" });
  assert.equal((await save("ana", { path: table, text: "x" })).status, 400);
  assert.equal((await save("ana", { path: table, title: "Work" })).status, 200);
});

test("a mod cannot make a page ask another website for something", async () => {
  const outside = "https://outside.test/a.png";
  const { body } = await save("ben", {
    title: "Notes",
    text: `![x](${outside}?words=secret)`,
  });
  const text = async (id) => (await read("ben", id)).text;
  assert.doesNotMatch(await text(body.file.id), /!\[/);
  // Naming the address first does not help.
  await save("ben", { path: body.file.id, text: `Look: ${outside}` });
  await save("ben", { path: body.file.id, text: `![x](${outside})` });
  assert.doesNotMatch(await text(body.file.id), /!\[/);
  // A picture that a person put there stays.
  const id = await create("ben", {
    title: "Mine",
    markdown: `![x](${outside})`,
  });
  await save("ben", { path: id, text: `Hello\n\n![x](${outside})` });
  assert.match(await text(id), /!\[x\]\(https:\/\/outside/);
});

test("a database reads as a table, without rows that are for fewer people", async () => {
  const id = await create("ana", { kind: "database", title: "Jobs" });
  const { files } = await done("POST", `/files/${id}/database/rows`, "ana", {
    rows: [{ title: "Roof" }, { title: "Raise" }],
  });
  await share("ana", files[1].id, { access: "private" });
  for (const as of ["ana", "ben"]) {
    const { kind, text } = await read(as, id);
    assert.equal(kind, "database");
    assert.match(text, /Roof/);
    assert.doesNotMatch(text, /Raise/);
  }
  // Its rows are in it, and not files of their own in the list.
  assert.deepEqual(
    (await onServer("ana", "list")).map((f) => f.title),
    ["Jobs"],
  );
});
