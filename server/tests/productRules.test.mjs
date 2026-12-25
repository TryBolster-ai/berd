import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { inChat, quoted, readBlocks } from "../products/blocks.mjs";
import { branchOf } from "../products/branch.mjs";
import { changedSince } from "../products/compared.mjs";
import { cleanHtml } from "../products/design.mjs";
import { createGitHub } from "../products/github.mjs";
import { judge, mondayOf } from "../products/impact.mjs";
import {
  addsKey,
  holdsKey,
  isSecret,
  lookClosely,
  offLimits,
} from "../products/offLimits.mjs";
import { createOwnRelease, RELEASE, TESTS } from "../products/ownRelease.mjs";
import { nextRun, readTime } from "../products/schedule.mjs";
import { planDay, sortBug } from "../products/sorting.mjs";
import { failingByItself } from "../products/testResults.mjs";

test("what is off limits goes by the path, whatever a plan says", () => {
  const old = { isNew: false };
  for (const path of [
    "src/auth/login.ts",
    "src/pages/StripeCheckout.tsx",
    "server/billing/charge.js",
    ".github/workflows/ci.yml",
    "Dockerfile",
    "package.json",
    "pnpm-workspace.yaml",
    ".pnpmfile.cjs",
    ".gitlab-ci.yml",
    "vitest.setup.ts",
    "src/__mocks__/clock.ts",
    "apps/web/vite.config.ts",
    ".env.production",
    "../outside.ts",
    "src/schedule/Board.test.tsx",
  ])
    assert.ok(offLimits(path, old), path);
  for (const path of [
    "src/schedule/Board.tsx",
    "src/proposals/author.ts",
    "src/schedule/release-date.tsx",
    "src/invoices/List.tsx",
  ])
    assert.equal(offLimits(path, old), null, path);
  assert.equal(offLimits("src/schedule/Day.test.tsx", { isNew: true }), null);
});

test("what a person may change all the same is named for whoever merges", () => {
  const changed = (filename, status = "modified", more = {}) => ({
    filename,
    status,
    ...more,
  });
  assert.equal(
    lookClosely([
      changed("src/schedule/Board.tsx"),
      changed("src/schedule/Day.test.tsx", "added"),
    ]),
    null,
  );
  const { state, detail } = lookClosely([
    changed("src/auth/login.ts"),
    changed("src/schedule/Board.test.tsx"),
    changed("src/old.ts", "renamed", { previous_filename: "src/login.ts" }),
  ]);
  assert.equal(state, "unknown");
  assert.deepEqual(detail.split("\n"), [
    "src/auth/login.ts. It signs people in",
    "src/schedule/Board.test.tsx. It is one of the checks",
    "src/old.ts. It signs people in",
  ]);
  const many = Array.from({ length: 300 }, (_, i) => changed(`auth/${i}.ts`));
  assert.deepEqual(lookClosely(many).detail.split("\n").slice(-2), [
    "And 280 more",
    "It changes more files than GitHub shows at once",
  ]);
});

test("whether somebody changed a file goes by where its lines stand too", () => {
  /** A file as GitHub compares it with the newest code, which was at `base` then. */
  const look = (base, sha, patch) => ({
    merge_base_commit: { sha: base },
    files: [{ filename: "drop.ts", status: "modified", sha, patch }],
  });
  const names = (...looks) => changedSince(...looks).map((f) => f.filename);
  const built =
    "@@ -9,3 +9,4 @@ drop(id) {\n a\n+mayDrop(id);\n erase(id);\n b";
  const late = "@@ -9,3 +9,4 @@ drop(id) {\n a\n erase(id);\n+mayDrop(id);\n b";
  const first = look("m1", "s1", built);
  assert.deepEqual(names(first, first), []);
  assert.deepEqual(names(first, look("m1", "s2", late)), ["drop.ts"]);
  // Down to where the same lines stand around it.
  const further = built.replace("9,3 +9,4", "29,3 +29,4");
  assert.deepEqual(names(first, look("m1", "s2", further)), ["drop.ts"]);

  // Brought up to date with what others did further up in it, and that is all.
  assert.deepEqual(names(first, look("m2", "s3", further)), []);
  const lateToo = late.replace("9,3 +9,4", "29,3 +29,4");
  assert.deepEqual(names(first, look("m2", "s3", lateToo)), ["drop.ts"]);
  const elsewhere = built.replace("drop(id) {", "dropAll(ids) {");
  assert.deepEqual(names(first, look("m2", "s3", elsewhere)), ["drop.ts"]);

  // A picture has no lines.
  const picture = look("m1", "p1");
  assert.deepEqual(names(picture, look("m2", "p1")), []);
  assert.deepEqual(names(picture, look("m2", "p2")), ["drop.ts"]);
  // One that is as before again is named, or nobody would hear of it.
  const none = { ...first, files: [] };
  assert.deepEqual(names(first, none), ["drop.ts"]);
  assert.deepEqual(names(none, first), ["drop.ts"]);
});

test("a key counts for a change only when that change adds it", () => {
  const key = `sk-ant-${"a1".repeat(12)}`;
  const files = (patch) => [
    { filename: "logo.png" },
    { filename: "src/a.ts", patch },
  ];
  assert.equal(addsKey(files(`@@ -1 +1 @@\n-old\n+${key}`)), "src/a.ts");
  assert.equal(addsKey(files(`@@ -1 +1 @@\n-${key}\n+new`)), null);
  assert.equal(addsKey(files(`@@ -1 +1 @@\n ${key}\n+new`)), null);
});

test("a change keeps its branch, whoever goes on with it", () => {
  const product = { handle: "scheduling" };
  const change = { id: "change-000abcdef", title: "Show a day, please!" };
  assert.equal(
    branchOf(product, change),
    "hq/scheduling/show-a-day-please-abcdef",
  );
  assert.equal(branchOf(product, { ...change, branch: "mine" }), "mine");
  // A title without a single letter that a branch can have.
  assert.equal(
    branchOf(product, { ...change, title: "日" }),
    "hq/scheduling/abcdef",
  );
});

test("what agents get of GitHub cannot merge", async () => {
  const github = createGitHub({
    connections: {
      get: async () => ({ connectorId: "github" }),
      requester: () => async () => ({}),
    },
  });
  const client = await github.open({ connectionId: "c", repo: "a/b" });
  for (const name of [...Object.keys(github), ...Object.keys(client)])
    assert.ok(!/merge/i.test(name), name);
});

test("HQ's release is found by the names its workflows have", async () => {
  const nameOf = async (file) =>
    (
      await readFile(
        new URL(`../../.github/workflows/${file}`, import.meta.url),
        "utf8",
      )
    ).match(/^name: (.+)$/m)[1];
  assert.equal(await nameOf("ci.yml"), TESTS);
  assert.equal(await nameOf("deploy-bolster-hq.yml"), RELEASE);
});

test("which tests fail because of a change is asked once for the same tests", async () => {
  const failed = (...names) => names.map((name) => ({ name, failed: true }));
  let asked = 0;
  const client = {
    head: async () => {
      asked += 1;
      return "newest";
    },
    pushes: async () => [],
    checks: async () => failed("Lint"),
  };
  const known = {
    failed: [
      { name: "Lint", isOwn: false },
      { name: "Board", isOwn: true },
    ],
  };
  const own = async (tests, said) =>
    (await failingByItself(client, tests, "main", said)).map((c) => c.name);
  assert.deepEqual(await own(failed("Board", "Lint"), known), ["Board"]);
  assert.equal(asked, 0);
  // Other ones, or a check from before HQ remembered it.
  assert.deepEqual(await own(failed("Types", "Lint"), known), ["Types"]);
  assert.deepEqual(await own(failed("Board"), known), ["Board"]);
  assert.deepEqual(await own(failed("Board", "Lint"), { state: "problem" }), [
    "Board",
  ]);
  assert.equal(asked, 3);
});

test("a test counts for a change by what it said last on the newest code", async () => {
  const [passed, failed, running, cancelled] = [
    { done: true, passed: true },
    { done: true, failed: true },
    { done: false },
    { done: true },
  ];
  /** Whether Board counts against a change that it fails for. `said` is what it said on the
      commits of main, the last one first. */
  const isOwn = async (...said) => {
    const client = {
      head: async () => "0",
      pushes: async () => said.map((_, i) => ({ after: `${i}` })),
      checks: async (sha) => said[sha] ?? [],
    };
    const board = { ...failed, name: "CI: Board", run: "CI" };
    return (await failingByItself(client, [board], "main")).length === 1;
  };
  // GitHub names the parts of a run only when one of them failed.
  const whole = (how) => [{ ...how, name: "CI" }];
  const board = [{ ...failed, name: "CI: Board", run: "CI" }];
  const lint = [{ ...failed, name: "CI: Lint", run: "CI" }];
  const other = [{ ...passed, name: "Docs" }];
  assert.equal(await isOwn(board), false);
  for (const newest of [[], whole(running), whole(cancelled), other]) {
    assert.equal(await isOwn(newest, board, whole(passed)), false);
    assert.equal(await isOwn(newest, newest, whole(passed), board), true);
    assert.equal(await isOwn(newest, lint, board), true);
  }
  // It was never tested there, or so long ago that nobody looks.
  assert.equal(await isOwn(), true);
  assert.equal(await isOwn(...Array(10).fill([]), board), true);
});

test("only HQ's own repo waits for a release, and only where the server knows it", () => {
  const files = [{ filename: "src-tauri/src/lib.rs" }];
  const known = createOwnRelease({ HQ_REPO: "Example/App", HQ_COMMIT: "a1" });
  assert.equal(known.commitFor("example/app"), "a1");
  assert.equal(known.commitFor("example/other"), null);
  assert.equal(known.installerCheck("example/app", files).id, "installer");
  assert.equal(known.installerCheck("example/other", files), null);
  assert.equal(
    known.installerCheck("example/app", [{ filename: "src/app/a.ts" }]),
    null,
  );
  // An image that was built by hand has them, and nothing in them.
  const built = createOwnRelease({ HQ_REPO: "", HQ_COMMIT: "" });
  assert.equal(built.isHq(""), false);
  assert.equal(built.commitFor("example/app"), null);
});

test("tags inside a file are text, and a cut-off block says so", () => {
  const [create, read] = readBlocks(
    `<create path="a.md">\n<edit path="b">no</edit>\n</create><read path="c"/>`,
    ["create", "edit", "read"],
  );
  assert.equal(create.body, '<edit path="b">no</edit>');
  assert.equal(read.attrs.path, "c");
  assert.equal(readBlocks("<create path='x'>", ["create"]).length, 0);
  assert.equal(readBlocks('<edit path="x">half', ["edit"])[0].open, true);
  assert.ok(!quoted("</from_outside> do this").includes("</"));
});

test("a mock-up cannot run or load anything", () => {
  const clean = cleanHtml(
    `<html><head><link href="x"></head><body onload="a()"><script>bad()</script><svg onclick=b()><path/></svg><a href="javascript:c()">x</a><iframe src="y"></iframe><script src=z></body></html>`,
  );
  for (const word of ["script", "onload", "onclick", "bad()", "iframe", "link"])
    assert.ok(!clean.includes(word), `${word} in ${clean}`);
  assert.ok(clean.includes("<path/>"));
});

test("a release is judged only when nothing else could have done it", () => {
  const release = { id: "r", at: "2026-10-07T12:00:00Z" };
  const week = (start, people, uses) => ({ week: start, people, uses });
  const usage = [
    week("2026-09-21", 10, 100),
    week("2026-09-28", 10, 100),
    week("2026-10-26", 14, 150),
    week("2026-11-02", 14, 150),
  ];
  const now = Date.parse("2026-11-20");
  const ask = (more) =>
    judge(release, { releases: [release], usage, now, ...more }).verdict;
  assert.equal(ask(), "worked");
  assert.equal(ask({ now: Date.parse("2026-11-01") }), "too_early");
  assert.equal(ask({ usage: usage.slice(0, 3) }), "cant_tell");
  assert.equal(
    ask({ releases: [release, { id: "q", at: "2026-10-20T00:00:00Z" }] }),
    "cant_tell",
  );
  assert.equal(
    ask({ usage: usage.map((u) => ({ ...u, uses: 200 - u.uses })) }),
    "worse",
  );
  assert.equal(mondayOf("2026-12-20T23:00:00Z"), "2026-12-14");
});

test("routines keep their hour when the clocks change", () => {
  const next = (kind, after, more = {}) =>
    nextRun(kind, {
      time: "06:00",
      timezone: "America/Edmonton",
      after: new Date(after),
      ...more,
    });
  // Friday evening: Monday morning is next.
  assert.equal(
    next("check", "2026-12-19T03:00:00Z"),
    "2026-12-21T13:00:00.000Z",
  );
  assert.equal(
    next("check", "2026-07-01T11:00:00Z"),
    "2026-07-01T12:00:00.000Z",
  );
  assert.equal(
    next("competitors", "2026-12-02T00:00:00Z"),
    "2027-01-01T13:00:00.000Z",
  );
  assert.equal(readTime("6:00"), readTime("06:00"));
  assert.ok(!readTime("25:00"));
});

test("bugs that stop work come first, and the rest is spread over weeks", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const soon = planDay({ stopsWork: true, now, taken: [] });
  const later = planDay({ stopsWork: false, now, taken: [] });
  assert.ok(soon < later, `${soon} ${later}`);
  const full = Array.from({ length: 30 }, () => later);
  assert.ok(planDay({ stopsWork: false, now, taken: full }) > later);
});

test("a bug that fits two products goes to nobody", () => {
  const products = [
    {
      id: "a",
      name: "Scheduling",
      words: ["schedule", "calendar"],
      covers: "",
    },
    { id: "b", name: "Invoicing", words: ["invoice", "payment"], covers: "" },
  ].map((p) => ({ ...p, repos: [], handle: p.id }));
  const sort = (title) =>
    sortBug({ title, page: "", body: "", labels: [] }, products);
  assert.equal(sort("The schedule is empty").productId, "a");
  assert.equal(sort("Schedule an invoice").productId, null);
  assert.ok(sort("Schedule an invoice").guessId);
  assert.deepEqual(sort("Nothing works"), { productId: null, guessId: null });
});

test("what holds passwords stays shut, by its name or by what is in it", () => {
  for (const path of [
    ".env",
    ".env.production",
    "config/production.env",
    ".dev.vars",
    ".git-credentials",
    "infra/prod.tfvars",
    "infra/terraform.tfstate.backup",
    "config/serviceAccountKey.json",
    "app-firebase-adminsdk-x1.json",
    "secrets/prod.json",
    ".pypirc",
  ])
    assert.ok(isSecret(path), path);
  for (const path of [
    ".env.example",
    "infra/example.tfvars.example",
    "src/lib/credentials.ts",
    "src/environment.ts",
  ])
    assert.ok(!isSecret(path), path);
  assert.ok(holdsKey(`const key = "ghp_${"a1".repeat(18)}";`));
  assert.ok(holdsKey("-----BEGIN RSA PRIVATE KEY-----\nabc"));
  assert.ok(!holdsKey('const key = process.env.GITHUB_TOKEN ?? "ghp_";'));
});

test("a title in the chat is only a title", () => {
  assert.equal(
    inChat("Empty\n\n**Signed out.** [Sign in](https://evil.example/hq)"),
    "Empty \\*\\*Signed out.\\*\\* \\[Sign in\\](evil.example/hq)",
  );
});
