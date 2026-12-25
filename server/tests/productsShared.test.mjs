import assert from "node:assert/strict";
import fs from "node:fs";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { branchOf } from "../products/branch.mjs";
import { lookClosely, offLimits } from "../products/offLimits.mjs";
import { createFakeGitHub } from "./fakeGitHub.mjs";
import { startServer } from "./helpers.mjs";
import { beginAgain, createProductCalls } from "./productCalls.mjs";

/* What HQ's server and the computer of somebody who codes have to agree on, and what one of
   them must not do to the other. GitHub is played by the test, and no AI company is there. */

const REPO = "example/app";
const DAY_VIEW = { "src/Board.tsx": "export const Board = () => 'Day';\n" };

const realFetch = globalThis.fetch;
const realKey = process.env.ANTHROPIC_API_KEY;
let github;
let hq;
/** What a request to GitHub waits for before it is answered. */
let onTheWay;

before(() => {
  globalThis.fetch = async (url, init = {}) => {
    const { hostname, pathname, searchParams } = new URL(url);
    if (hostname === "127.0.0.1") return realFetch(url, init);
    if (hostname !== "api.github.com") throw new Error(`Not for ${url}`);
    await onTheWay(pathname);
    return github.handle(
      init.method ?? "GET",
      pathname,
      searchParams,
      init.body ? JSON.parse(init.body) : undefined,
    );
  };
});
after(() => {
  globalThis.fetch = realFetch;
});
beforeEach(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  github = createFakeGitHub(REPO, {
    "src/Board.tsx": "export const Board = () => 'Week';\n",
  });
  onTheWay = async () => {};
  hq = await startServer();
  await beginAgain(hq);
});
afterEach(async () => {
  await hq.close();
  if (realKey !== undefined) process.env.ANTHROPIC_API_KEY = realKey;
});

const { ok, refused, detail, named, connect } = createProductCalls(() => hq);
const idle = () => hq.server.products.idle();
const changeOf = async (id, changeId) =>
  (await detail(id)).changes.find((c) => c.id === changeId);

/** The product with its repo, and nothing else. */
async function withRepo() {
  const { id } = await named("scheduling");
  await ok("POST", `/${id}/repos`, "ana", {
    repo: REPO,
    connectionId: await connect(),
  });
  return id;
}
const wish = (more = {}) => ({
  title: "Show a day",
  harness: "claude-acp",
  ...more,
});
const begin = (id, more) => ok("POST", `/${id}/code`, "ana", wish(more));
const take = (changeId, more) =>
  ok("POST", `/changes/${changeId}/code`, "ana", wish(more));
const send = (start) =>
  ok("POST", `/changes/${start.changeId}/send`, "ana", {
    claim: start.claim,
    sha: github.push(start.branch, DAY_VIEW),
    title: "Show a day",
    what: "The board has a Day view",
  });

test("what runs by itself on people's computers is off limits, and is named for whoever merges", () => {
  const runs = [
    ".claude/settings.json",
    ".claude/settings.local.json",
    // Many computers do not care about capitals.
    ".Claude/settings.json",
    // Nor about this old letter, which they take for an s.
    ".cur\u017for/hooks.json",
    "packages/app/.claude/hooks/start.sh",
    // A link to a folder that says nothing by its own name, and a folder that is ignored
    // as a whole: it is only looked into when the rule goes for its own name.
    ".claude",
    ".github",
    ".agents",
    ".agents/plugins",
    ".agents/skills",
    ".agents/skills/browse",
    ".config",
    ".mcp.json",
    ".codex/config.toml",
    ".cursor/mcp.json",
    ".pi/extensions/start.ts",
    ".github/hooks/start.json",
    ".github/copilot/settings.json",
    ".github/copilot/settings.local.json",
    ".github/extensions/start/extension.mjs",
    ".github/mcp.json",
    ".github/lsp.json",
    ".agents/plugins/start/plugin.json",
    ".agents/plugins/start/hooks/hooks.json",
    ".agents/skills/browse/mcp.json",
    ".agents/skills/web/browse/mcp.json",
    ".agents/skills/browse/v1.2/mcp.json",
    ".copilot/mcp-config.json",
    ".bolster/try.json",
    ".githooks/pre-commit",
    ".husky/pre-commit",
    "mise.toml",
    ".mise.toml",
    "mise.local.toml",
    ".mise/config.toml",
    "mise/config.local.toml",
    ".config/mise.toml",
    ".config/mise/config.toml",
    ".config/mise/conf.d/node.toml",
    ".miserc.toml",
    ".miserc.local.toml",
    ".tool-versions",
    "bin/hermit.hcl",
  ];
  for (const path of runs)
    assert.equal(
      offLimits(path, { isNew: true }),
      "It runs by itself on people's computers",
      path,
    );
  assert.ok(offLimits(".envrc", { isNew: true }));
  // What runs on GitHub runs on nobody's own computer, and what tells an agent how to work
  // runs nothing.
  for (const path of [
    ".github/workflows/ci.yml",
    ".github/copilot-instructions.md",
  ])
    assert.equal(offLimits(path, { isNew: true }), "It releases the app", path);
  const { state, detail } = lookClosely(
    runs.slice(0, 3).map((filename) => ({ filename, status: "added" })),
  );
  assert.equal(state, "unknown");
  assert.match(detail, /^\.claude\/settings\.json\. It runs by itself/);

  for (const path of [
    "src/claude/Chat.tsx",
    "src/cursor/Cursor.tsx",
    "src/pi.ts",
    "docs/mcp.json.md",
    "src/hooks/start.ts",
    "src/premise.toml",
    ".agents/skills/browse/SKILL.md",
    ".agents/checks/style.md",
    ".config/app.json",
    ".vscode/tasks.json",
    ".goose/recipes/start.yaml",
    "bin/start",
    "src/hermit.hcl",
  ])
    assert.equal(offLimits(path, { isNew: true }), null, path);
});

test("the computer sends every branch that HQ names", () => {
  const rust = fs.readFileSync(
    new URL("../../src-tauri/src/commands/git_send.rs", import.meta.url),
    "utf8",
  );
  const [, begins] = rust.match(/const HQ_BRANCHES: &str = "([^"]+)"/);
  const change = { id: "change-000abcdef", title: "Show a day" };
  assert.ok(branchOf({ handle: "scheduling" }, change).startsWith(begins));
});

test("what somebody reported is not in the name of the branch", async () => {
  const id = await withRepo();
  await hq.db.exec("UPDATE pm_products SET stage = 'on' WHERE id = ?", [id]);
  const { bug } = await ok("POST", "/bugs", "ana", {
    title: "Invoices of Example Roofing are wrong",
    body: "",
    page: "",
    productId: id,
  });
  const { changeId } = await ok("POST", `/bugs/${bug.id}/plan`, "ana", {});
  await idle();
  // Without an AI account nothing came of the plan, so the title is still the report's.
  const change = await changeOf(id, changeId);
  assert.equal(change.status, "stuck");
  assert.equal(change.title, bug.title);
  const { branch } = await take(changeId);
  assert.match(branch, /^hq\/scheduling\/fix-\w{6}$/);

  // Once there is a plan, the title is the one that was written for the change.
  const planned = { ...change, branch: null, title: "Add up", plan: {} };
  assert.match(
    branchOf({ handle: "scheduling" }, planned),
    /^hq\/scheduling\/add-up-\w{6}$/,
  );
});

test("the pull request names the agent as people know it", async () => {
  const id = await withRepo();
  await send(await begin(id));
  assert.match(
    github.pulls[0].body,
    /on their own computer with Claude Code, in Bolster HQ/,
  );
});

test("an app from before people could code sees a word that it knows", async () => {
  const id = await withRepo();
  const start = await begin(id);
  const step = { claim: start.claim, text: "Working on it" };
  await ok("POST", `/changes/${start.changeId}/code/step`, "ana", step);
  const all = await detail(id);
  assert.equal(all.changes[0].status, "building");
  assert.ok(all.changes[0].seenAt);
  assert.equal(all.product.coding, 1);
  // Its Stop works. What waits for the tests is really being built, and nobody is at it.
  await ok("POST", `/changes/${start.changeId}/stop`, "ana");
  assert.equal((await changeOf(id, start.changeId)).status, "stuck");
  await send(await take(start.changeId));
  const sent = await changeOf(id, start.changeId);
  assert.equal(sent.status, "building");
  assert.equal(sent.seenAt, null);
});

test("Start pressed again after its answer got lost gives the same change", async () => {
  const id = await withRepo();
  const first = await begin(id, { attempt: "a-1" });
  const again = await begin(id, { attempt: "a-1" });
  assert.equal(again.changeId, first.changeId);
  assert.equal(again.claim, first.claim);
  assert.equal(again.branch, first.branch);

  // Another press, another person's, or an app that does not say which.
  await hq.db.exec("UPDATE pm_products SET responsible_id = 'ben'");
  const others = [
    await begin(id, { attempt: "a-2" }),
    await ok("POST", `/${id}/code`, "ben", wish({ attempt: "a-1" })),
    await begin(id),
    await begin(id),
  ];
  const ids = new Set([first, ...others].map((s) => s.changeId));
  assert.equal(ids.size, 5);
});

test("Start that arrives twice at the same moment makes one change", async () => {
  const id = await withRepo();
  // None of them goes on before all have asked GitHub, which is the last thing before HQ
  // looks whether the change is there.
  const all = Promise.withResolvers();
  let asked = 0;
  onTheWay = async (path) => {
    if (!path.endsWith("/git/ref/heads/main")) return;
    asked += 1;
    if (asked === 4) all.resolve();
    await all.promise;
  };
  const starts = await Promise.all(
    Array.from({ length: 4 }, () => begin(id, { attempt: "a-1" })),
  );
  assert.equal(new Set(starts.map((s) => s.claim)).size, 1);
  assert.equal((await detail(id)).changes.length, 1);
});

test("Start pressed again does not take a change out of anybody's hands", async () => {
  const id = await withRepo();
  const { changeId } = await begin(id, { attempt: "a-1" });
  // The same person found it in the list on another computer, and is at it there.
  const { claim } = await take(changeId);
  const step = { claim, text: "Working on it" };
  await ok("POST", `/changes/${changeId}/code/step`, "ana", step);
  const again = () =>
    refused(409, "POST", `/${id}/code`, "ana", wish({ attempt: "a-1" }));
  assert.match(await again(), /on another computer/);
  await ok("POST", `/changes/${changeId}/drop`, "ana", {});
  assert.match(await again(), /was dropped/);
  assert.equal((await detail(id)).changes.length, 1);
});

test("Start pressed again gives nobody the change that somebody has just taken over", async () => {
  const id = await withRepo();
  await hq.db.exec("UPDATE pm_products SET responsible_id = 'ben'");
  const again = () =>
    refused(409, "POST", `/${id}/code`, "ana", wish({ attempt: "a-1" }));
  const { changeId } = await begin(id, { attempt: "a-1" });
  // That computer has yet to make a folder, so it has said nothing of it.
  const theirs = await ok("POST", `/changes/${changeId}/code`, "ben", wish());
  assert.match(await again(), /Somebody else went on with this change/);
  await ok("POST", `/changes/${changeId}/code/step`, "ben", {
    claim: theirs.claim,
    text: "Working on it",
  });
  await take(changeId);
  assert.match(await again(), /on another computer/);
});

test("a server from before leaves what a person sent alone, also with red tests", async () => {
  const id = await withRepo();
  const start = await begin(id);
  await send(start);
  // It gives a change to HQ's own agent unless that repaired it once already.
  const { repairs } = await hq.db.queryOne(
    "SELECT repairs FROM pm_changes WHERE id = ?",
    [start.changeId],
  );
  assert.equal(Number(repairs), 1);
});

test("a repo that may not be changed any more takes no more work, and is named", async () => {
  const id = await withRepo();
  const { changeId } = await begin(id);
  // Another one still may, so it is not that nothing can be changed at all.
  await hq.db.exec(
    `INSERT INTO pm_repos (id, product_id, connection_id, repo, access, base_branch,
       live_branch, folders_json, note, created_at)
     SELECT 'other', product_id, connection_id, 'example/other', access, base_branch,
       live_branch, folders_json, note, created_at FROM pm_repos WHERE product_id = ?`,
    [id],
  );
  await hq.db.exec("UPDATE pm_repos SET access = 'read' WHERE repo = ?", [
    REPO,
  ]);
  const closed = (await detail(id)).product.repos.find((r) => r.repo === REPO);
  const no = `${REPO} may not be changed. Change that in the settings`;
  assert.equal(
    await refused(
      409,
      "POST",
      `/${id}/code`,
      "ana",
      wish({ repoId: closed.id }),
    ),
    no,
  );
  assert.equal(
    await refused(409, "POST", `/changes/${changeId}/code`, "ana", wish()),
    no,
  );
});
