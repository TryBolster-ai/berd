import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createFiles } from "../files/index.mjs";
import { markdownToPage } from "../shared/page/format.mjs";
import { startServer } from "./helpers.mjs";

/* The company brain, with a stand-in for git. */
let hq;
let files;
const git = new Map();
before(async () => {
  hq = await startServer();
  for (const [id, members] of [
    ["open", null],
    ["closed", ["ana"]],
  ])
    await hq.db.exec(
      `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, member_ids_json)
       VALUES (?, ?, 'v', '', 'main', '', '', 1, ?, ?) ON CONFLICT(id) DO UPDATE SET is_private = excluded.is_private, member_ids_json = excluded.member_ids_json, is_brain = 1`,
      [id, `co/${id}-brain`, members ? 1 : 0, JSON.stringify(members ?? [])],
    );
  files = createFiles({
    db: hq.db,
    blobs: null,
    broadcast: () => {},
    admins: async () => () => false,
    git: {
      commit(doc) {
        git.set(`${doc.repoId}/${doc.relPath}`, doc);
        return { commitHash: "abc" };
      },
      remove: ({ repoId, relPath }) => git.delete(`${repoId}/${relPath}`),
    },
  });
});
after(async () => {
  await files.stop();
  await hq.close();
});

const names = async (who) =>
  (await files.tree.list(who)).map((f) => f.title).sort();
const page = async (who, title) =>
  (await files.tree.list(who)).find((f) => f.title === title);

test("documents from before files existed become pages for the same people", async () => {
  for (const [repo, path, title] of [
    ["open", "eng/how/deploy.md", "Deploy"],
    ["closed", "pay.md", "Pay"],
  ])
    await hq.db.exec(
      `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, summary, decisions_json, git_commit)
       VALUES (?, ?, ?, '', '', '', 'Press **go**.', '["Use git"]', '')`,
      [path, repo, title],
    );
  // Two people opening Files together make them once.
  await Promise.all([files.tree.list("ana"), files.tree.list("ben")]);
  assert.deepEqual(await names("ben"), ["Deploy", "eng", "how", "open-brain"]);
  assert.deepEqual(await names("ana"), [
    "Deploy",
    "Pay",
    "closed-brain",
    "eng",
    "how",
    "open-brain",
  ]);
  const { id } = await page("ben", "Deploy");
  assert.equal(
    await files.pages.markdown(id),
    "Press **go**.\n\n## Decisions\n\n- Use git",
  );
});

test("what an agent remembers is in the page, and what people write is in git", async () => {
  await files.brain.written({
    repoId: "open",
    relPath: "eng/how/deploy.md",
    title: "Deploy",
    content: "Ask Joe first.",
    author: "@coder",
  });
  const { id } = await page("ben", "Deploy");
  assert.equal(await files.pages.markdown(id), "Ask Joe first.");
  const { versions } = await files.history.list("ben", id);
  assert.deepEqual(
    [versions[0].kind, versions[0].authors],
    ["agent", ["@coder"]],
  );
  assert.equal(git.size, 0, "it came from git");

  await files.content.restore("ben", id, versions[1].id);
  await files.brain.flush();
  assert.match(git.get("open/eng/how/deploy.md").content, /Press \*\*go\*\*/);
  assert.equal(git.get("open/eng/how/deploy.md").author, "ben");
});

test("the trash takes a page away from the agents, and back", async () => {
  const { id } = await page("ben", "Deploy");
  await files.tree.trash("ben", id);
  assert.equal(git.size, 0);
  await files.tree.restore("ben", id);
  assert.equal(git.size, 1);
});

const inBrain = async (path) =>
  Boolean(
    await hq.db.queryOne("SELECT path FROM brain_docs WHERE path = ?", [path]),
  );
const ON = "open/eng/how/deploy.md";
const DEPLOY = "eng/how/deploy.md";

test("a page made private leaves the brain, and comes back when it is open", async () => {
  const { id } = await page("ben", "Deploy");
  // As the owner of what comes from the brain, who is HQ itself.
  await files.tree.share("hq", id, { access: "private" });
  assert.ok(!git.has(ON));
  assert.ok(!(await inBrain(DEPLOY)));
  // Nor does writing in it put it back.
  await files.pages.replace("hq", id, markdownToPage("Secret plan"), {
    kind: "edit",
  });
  await files.brain.flush();
  await files.brain.settle();
  assert.ok(!git.has(ON));
  assert.ok(!(await inBrain(DEPLOY)));

  await files.tree.share("hq", id, { access: "public" });
  assert.match(git.get(ON).content, /Secret plan/);
  assert.ok(await inBrain(DEPLOY));
  await files.tree.share("hq", id, { access: null });
});

test("a private folder takes the pages in it out of the brain", async () => {
  const { id } = await page("ben", "how");
  await files.tree.share("hq", id, { access: "private" });
  assert.ok(!(await inBrain(DEPLOY)));
  // What an agent remembers next to it is still for everyone.
  await files.brain.written({
    repoId: "open",
    relPath: "eng/how/test.md",
    title: "Test",
    content: "Run all.",
    author: "@coder",
  });
  assert.equal((await page("ben", "Test")).everyone, "editor");
  await files.tree.share("hq", id, { access: null });
  assert.ok(await inBrain(DEPLOY));
});

test("an agent does not write over a page that became private", async () => {
  const { id } = await page("ben", "Deploy");
  const secret = await files.pages.markdown(id);
  await files.tree.share("hq", id, { access: "private" });
  await files.brain.written({
    repoId: "open",
    relPath: DEPLOY,
    title: "Deploy",
    content: "New words.",
    author: "@coder",
  });
  assert.equal(await files.pages.markdown(id), secret);
  const added = await page("ben", "Deploy");
  assert.notEqual(added.id, id);
  assert.equal(await files.pages.markdown(added.id), "New words.");
});

test("moving a page somewhere private takes it out of the brain", async () => {
  const folder = await files.tree.create("ana", {
    kind: "folder",
    title: "Mine",
    access: "private",
  });
  const { id, brain } = await page("ben", "Deploy");
  await files.brain.renamed(id);
  assert.ok(await inBrain(brain.path));
  await hq.db.exec("UPDATE hq_files SET owner_id = 'ana' WHERE id = ?", [id]);
  await files.tree.update("ana", id, { parentId: folder });
  assert.ok(!(await inBrain(brain.path)));
  assert.ok(!git.has(ON));
});

test("a page of a private brain is marked so that mods leave it alone", async () => {
  const { id } = await page("ana", "Pay");
  await files.brain.renamed(id);
  const { restricted } = await hq.db.queryOne(
    "SELECT restricted FROM brain_docs WHERE path = 'pay.md'",
  );
  assert.equal(Number(restricted), 1);
  // Someone new can read that brain, but not this page.
  await files.tree.share("hq", id, {
    access: "private",
    people: { ana: "editor" },
  });
  assert.ok(await inBrain("pay.md"));
  await hq.db.exec(
    "UPDATE repositories SET member_ids_json = '[\"ana\",\"ben\"]' WHERE id = 'closed'",
  );
  await files.brain.settle();
  assert.ok(!(await inBrain("pay.md")));
});

test("a brain that is taken away does not open its documents to everyone", async () => {
  await hq.db.exec("DELETE FROM repositories WHERE id = 'closed'");
  assert.ok(!(await names("ben")).includes("Pay"));
});

test("a document that cannot be a page keeps nobody from their files", async (t) => {
  t.mock.method(console, "error", () => {});
  const add = (path, words) =>
    hq.db.exec(
      `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, summary, git_commit)
       VALUES (?, 'open', ?, '', '', '', ?, '')`,
      [path, path, words],
    );
  await add("endless.md", "word ".repeat(300_000));
  await add("short.md", "Fine.");
  const shown = await names("ben");
  assert.ok(shown.includes("short.md"));
  assert.ok(!shown.includes("endless.md"));
  // It is still in the brain, for the agents.
  assert.ok(
    await hq.db.queryOne("SELECT 1 FROM brain_docs WHERE path = 'endless.md'"),
  );
});

test("what HQ from before Files writes in a document gets into its page", async () => {
  const write = (path, title, words) =>
    hq.db.exec(
      `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, summary, git_commit)
       VALUES (?, 'open', ?, '', '', '', ?, '')
       ON CONFLICT(path) DO UPDATE SET title = excluded.title, summary = excluded.summary`,
      [path, title, words],
    );
  await write("plan.md", "Plan", "Build it.");
  const { id } = await page("ben", "Plan");
  await write("plan.md", "Big plan", "Build it twice.");
  await files.brain.takeOver();
  assert.equal(await files.pages.markdown(id), "Build it twice.");
  assert.equal((await files.tree.get("ben", id)).title, "Big plan");
  const { versions } = await files.history.list("ben", id);
  // What the page said before is still in its history.
  assert.ok(versions.length > 1);

  // What the page itself put in the brain is not news to it.
  await files.pages.replace("ben", id, markdownToPage("Build it here."));
  await files.brain.flush();
  assert.equal(git.get("open/plan.md").content, "Build it here.");
  await files.pages.replace("ben", id, markdownToPage("And here."));
  await files.brain.takeOver();
  assert.equal(await files.pages.markdown(id), "And here.");
});
