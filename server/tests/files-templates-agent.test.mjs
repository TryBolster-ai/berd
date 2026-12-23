import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";
import { standInModel } from "./standInModel.mjs";

/* Agents and templates: beside an empty page, and in chats. */

let model;
let hq;
before(async () => {
  model = standInModel();
  hq = await startServer();
});
beforeEach(async () => {
  model.forget();
  await clearFiles(hq.db);
});
after(async () => {
  model.leave();
  await hq.close();
});

const done = async (method, path, as, body) => {
  const res = await hq.call(method, `/files${path}`, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const create = async (as, input = {}) =>
  (await done("POST", "", as, { kind: "page", ...input })).file;
const get = async (as, id) => (await done("GET", `/${id}`, as)).file;
const markdown = async (as, id) =>
  (await done("GET", `/${id}/markdown`, as)).markdown;
const inside = async (as, id) =>
  (await done("GET", "", as)).files.filter((f) => f.parentId === id);
const ask = async (as, id, message, more = {}) => {
  await done("POST", `/${id}/agent`, as, { message, ...more });
  await hq.server.files.chats.idle();
  return (await done("GET", `/${id}/agent`, as)).messages.at(-1);
};
const prompt = (i) => JSON.stringify(model.requests[i].messages);
const run = (name, args, userId) =>
  hq.server.files.agentTools.find((t) => t.name === name).run(args, userId);

const START = "<start_from>ready-project-brief</start_from>";
const FILL =
  '<reply>Here is a start</reply><replace blocks="1">\n**In one sentence:** quotes in an hour\n</replace><title>Fast quotes</title>';

test("the agent starts an empty page from a template and fills it in, as one step", async () => {
  const own = await create("ben", { title: "House style brief" });
  await done("POST", `/${own.id}/template`, "ben");
  const secret = await create("ben", {
    title: "Secret plan",
    access: "private",
  });
  await done("POST", `/${secret.id}/template`, "ben");
  const page = await create("ana");
  model.answers = [START, FILL];
  const answer = await ask("ana", page.id, "Make a brief for faster quotes");
  assert.equal(answer.text, "Here is a start");
  assert.match(prompt(0), /ready-project-brief: /);
  assert.match(prompt(0), /House style brief/);
  assert.doesNotMatch(prompt(0), /Secret plan/);
  assert.doesNotMatch(prompt(1), /ready-project-brief: /, "chosen once");

  const now = await get("ana", page.id);
  assert.equal(now.title, "Fast quotes");
  assert.equal(now.icon, "🧭");
  const text = await markdown("ana", page.id);
  assert.match(text, /quotes in an hour/);
  const [tasks] = await inside("ana", page.id);
  assert.ok(text.includes(`::database{id="${tasks.id}"}`));

  await done("POST", `/${page.id}/agent/${answer.id}/undo`, "ana");
  const was = await get("ana", page.id);
  assert.equal(await markdown("ana", page.id), "");
  assert.equal(was.title, "");
  assert.equal(was.icon, null);
  assert.equal(was.cover, null);
  assert.equal((await get("ana", tasks.id)).trashed, true);
});

test("nothing of a template stays when the agent cannot go on", async () => {
  const page = await create("ana");
  const wrong = '<reply>Done</reply><replace blocks="99">\nx\n</replace>';
  model.answers = [START, wrong, wrong, wrong];
  const answer = await ask("ana", page.id, "Make a brief");
  assert.equal(answer.failed, true);
  assert.equal(await markdown("ana", page.id), "");
  assert.equal((await get("ana", page.id)).title, "");
  assert.equal(
    (await inside("ana", page.id)).every((f) => f.trashed),
    true,
  );
});

test("a page with something in it, and suggestions, are not started from one", async () => {
  const page = await create("ana", { markdown: "Our plan" });
  model.answers = [START, "<reply>It has text</reply>"];
  await ask("ana", page.id, "Make a brief");
  assert.doesNotMatch(prompt(0), /ready-/);
  assert.match(prompt(1), /cannot start from a template now/);
  assert.equal(await markdown("ana", page.id), "Our plan");

  const empty = await create("ana");
  model.requests = [];
  model.answers = ["<reply>Fine</reply>"];
  await ask("ana", empty.id, "Suggest something", { suggest: true });
  assert.doesNotMatch(prompt(0), /ready-/);
});

test("agents in a chat find templates and make files from them", async () => {
  const own = await create("ben", { title: "Site visit", access: "private" });
  const { file } = await done("POST", `/${own.id}/template`, "ben");
  const named = async (as) =>
    (await run("list_templates", {}, as)).templates.map((t) => t.title);
  assert.equal((await named("ben"))[0], "Site visit");
  assert.equal((await named("ana")).includes("Site visit"), false);
  assert.ok((await named("ana")).includes("Bug triage"));

  const made = await run(
    "create_from_template",
    { template: file.id, title: "Visit on Monday" },
    "ben",
  );
  assert.equal(made.private, true, "it is no more open than the template");
  assert.equal((await get("ben", made.fileId)).title, "Visit on Monday");
  const brief = await run(
    "create_from_template",
    { template: "ready-project-brief", title: "Faster quotes" },
    "ben",
  );
  assert.equal(brief.private, false);
  assert.match(brief.text, /::database\{id="file-/);
  await assert.rejects(
    run("create_from_template", { template: file.id, title: "x" }, "cleo"),
  );
});
