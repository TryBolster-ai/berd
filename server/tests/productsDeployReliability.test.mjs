import assert from "node:assert/strict";
import { test } from "node:test";
import { createCoding } from "../products/coding.mjs";
import { createGitHub } from "../products/github.mjs";
import { createMerging } from "../products/merging.mjs";
import { DEFAULT_UX_TESTING } from "../products/uxReview.mjs";
import { createFakeGitHub } from "./fakeGitHub.mjs";

const REPO = "example/app";

function setupCoding(initialFiles, wrapClient = (c) => c, extra = {}) {
  const fake = createFakeGitHub(REPO, initialFiles);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    return fake.handle(
      init.method ?? "GET",
      pathname,
      searchParams,
      init.body ? JSON.parse(init.body) : undefined,
    );
  };
  const gh = createGitHub({
    connections: {
      list: async () => [],
      get: async () => ({ id: "conn-1", connectorId: "github" }),
      requester:
        () =>
        async ({ method, url, body }) => {
          const res = await globalThis.fetch(url, {
            method,
            body: body ? JSON.stringify(body) : undefined,
          });
          if (!res.ok) {
            const err = new Error(`GitHub ${res.status}`);
            err.answered = res.status;
            throw err;
          }
          return res.status === 204 ? null : res.json();
        },
    },
  });
  const repo = {
    id: "repo-1",
    repo: REPO,
    baseBranch: "main",
    liveBranch: "main",
    access: "change",
    connectionId: "conn-1",
  };
  const product = {
    id: "prod-1",
    name: "app",
    repos: [repo],
    settings: {},
  };
  let storedChange = null;
  const coding = createCoding({
    store: {
      personOf: async () => ({ name: "tester", email: "tester@example.test" }),
      change: async () => storedChange,
      bugs: async () => [],
      keeps: async () => [],
    },
    work: {},
    design: {},
    github: {
      open: async (r) => wrapClient(await gh.open(r)),
    },
    pulls: {
      toKnow: () => [],
      words: async () => ({ title: "t", body: "b" }),
      offer: async (next, { sha }) => {
        storedChange = { ...next, sha, prNumber: 1, status: "building" };
        return {
          number: 1,
          html_url: `https://github.com/${REPO}/pull/1`,
          sha,
        };
      },
    },
    look: async () => {},
    mergeFor: extra.mergeFor,
  });
  const makeChange = (branch) => ({
    id: "change-1",
    status: "coding",
    claim: "claim-1",
    repo: REPO,
    branch,
    prNumber: null,
    sha: null,
    coder: { personId: "u1", harness: "claude-acp" },
    checks: [],
    plan: null,
  });
  return {
    fake,
    product,
    coding,
    makeChange,
    cleanup: () => {
      globalThis.fetch = realFetch;
    },
  };
}

test("UX testing defaults to opt-in and never returns uxReviewPrompt on mergeNow or mergeWhenReady", async () => {
  assert.equal(DEFAULT_UX_TESTING.enabledByDefault, false);

  const mergedCalls = [];
  const { fake, product, coding, makeChange, cleanup } = setupCoding(
    { "src/Button.tsx": "export const Button = () => 'old';\n" },
    (c) => c,
    {
      mergeFor: async (_personId, ch) => {
        mergedCalls.push(ch.id);
      },
    },
  );
  try {
    const baseSha = fake.refs.get("main");

    // 1. mergeNow with uxTest: true still omits uxReviewPrompt so post-merge coding never errors.
    const cNow = makeChange("hq/app/ux-now");
    const resNow = await coding.send(cNow, product, "u1", {
      claim: cNow.claim,
      baseSha,
      parentSha: baseSha,
      title: "Update button",
      what: "Updates button text",
      mergeNow: true,
      uxTest: true,
      workspaceFiles: [
        {
          path: "src/Button.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "export const Button = () => 'now';\n",
        },
      ],
    });
    assert.equal(mergedCalls.length, 1);
    assert.equal(resNow.uxReviewPrompt, undefined);

    // 2. mergeWhenReady with uxTest: true omits uxReviewPrompt so auto-launch is not cancelled.
    const cAuto = makeChange("hq/app/ux-auto");
    const resAuto = await coding.send(cAuto, product, "u1", {
      claim: cAuto.claim,
      baseSha,
      parentSha: baseSha,
      title: "Update button auto",
      what: "Updates button text",
      mergeWhenReady: true,
      uxTest: true,
      workspaceFiles: [
        {
          path: "src/Button.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "export const Button = () => 'auto';\n",
        },
      ],
    });
    assert.equal(resAuto.uxReviewPrompt, undefined);

    // 3. Review first with explicit uxTest: true still returns uxReviewPrompt.
    const cReview = makeChange("hq/app/ux-review");
    const resReview = await coding.send(cReview, product, "u1", {
      claim: cReview.claim,
      baseSha,
      parentSha: baseSha,
      title: "Update button review",
      what: "Updates button text",
      uxTest: true,
      workspaceFiles: [
        {
          path: "src/Button.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "export const Button = () => 'review';\n",
        },
      ],
    });
    assert.match(resReview.uxReviewPrompt ?? "", /Automated UX Review/);
  } finally {
    cleanup();
  }
});

test("3-way merge falls back to per-file client.fileAt() when recursive filesAt() is truncated", async () => {
  const baseText = "line 1\nline 2\nline 3\nline 4\nline 5\n";
  const mainText = "line 1 main\nline 2\nline 3\nline 4\nline 5\n";
  let baseSha = "";
  let mainSha = "";
  const { fake, product, coding, makeChange, cleanup } = setupCoding(
    { "src/Board.tsx": baseText },
    (client) => ({
      ...client,
      filesAt: async () => null,
      fileAt: async (ref, path) => {
        if (path !== "src/Board.tsx") throw new Error("missing");
        if (ref === baseSha)
          return { path, encoding: "utf8", content: baseText };
        if (ref === mainSha)
          return { path, encoding: "utf8", content: mainText };
        throw new Error("unknown ref");
      },
    }),
  );
  try {
    baseSha = fake.refs.get("main");
    mainSha = fake.commit("main", { "src/Board.tsx": mainText }, "main edit");

    const ch = makeChange("hq/app/truncated-fileat");
    const res = await coding.send(ch, product, "u1", {
      claim: ch.claim,
      baseSha,
      parentSha: baseSha,
      title: "Clean merge on truncated tree",
      what: "Merges cleanly via fileAt fallback",
      workspaceFiles: [
        {
          path: "src/Board.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "line 1\nline 2\nline 3\nline 4\nline 5 local\n",
        },
      ],
    });
    assert.ok(res.sha);
    assert.equal(
      fake.filesOn(ch.branch).get("src/Board.tsx"),
      "line 1 main\nline 2\nline 3\nline 4\nline 5 local\n",
    );
  } finally {
    cleanup();
  }
});

test("mergeFor retries transient GitHub 405 while pull.mergeable is still computing", async () => {
  let mergeAttempts = 0;
  let pullState = {
    state: "open",
    draft: false,
    merged_at: null,
    mergeable: null,
    mergeable_state: "unknown",
    base: { ref: "main" },
    head: { sha: "sha-1" },
    body: "Summary",
  };
  let deleted = false;
  const mergeFor = createMerging({
    work: {
      mayMerge: () => {},
      merging: async (c) => c,
      notMerged: async () => {},
    },
    github: {
      open: async () => ({
        pull: async () => ({ ...pullState }),
        deleteBranch: async () => {
          deleted = true;
        },
      }),
    },
    merge: async () => {
      mergeAttempts++;
      if (mergeAttempts < 3) {
        const err = new Error("Pull Request is not mergeable");
        err.answered = 405;
        throw err;
      }
      pullState = {
        ...pullState,
        mergeable: true,
        mergeable_state: "clean",
        merged_at: "2026-12-28T00:00:00Z",
      };
    },
    look: async () => {},
    retryDelays: [0, 0, 0],
  });

  const product = {
    id: "p1",
    repos: [
      {
        repo: REPO,
        access: "change",
        baseBranch: "main",
        liveBranch: "main",
      },
    ],
    settings: {},
  };
  const change = {
    id: "c1",
    title: "Fast merge",
    repo: REPO,
    branch: "hq/app/fast",
    prNumber: 7,
    sha: "sha-1",
    status: "building",
    checks: [],
    plan: null,
  };

  await mergeFor("u1", change, product, { sha: "sha-1", anyway: true });
  assert.equal(mergeAttempts, 3);
  assert.equal(deleted, true);
});

test("mergeFor does not retry when GitHub reports a real conflict or branch rule refusal", async () => {
  let mergeAttempts = 0;
  let notMergedCalled = false;
  const mergeFor = createMerging({
    work: {
      mayMerge: () => {},
      merging: async (c) => c,
      notMerged: async () => {
        notMergedCalled = true;
      },
    },
    github: {
      open: async () => ({
        pull: async () => ({
          state: "open",
          draft: false,
          merged_at: null,
          mergeable: true,
          mergeable_state: "blocked",
          base: { ref: "main" },
          head: { sha: "sha-1" },
          body: "Summary",
        }),
        deleteBranch: async () => {},
      }),
    },
    merge: async () => {
      mergeAttempts++;
      const err = new Error("Required status check is expected");
      err.answered = 405;
      throw err;
    },
    look: async () => {},
    retryDelays: [0, 0, 0],
  });

  const product = {
    id: "p1",
    repos: [
      {
        repo: REPO,
        access: "change",
        baseBranch: "main",
        liveBranch: "main",
      },
    ],
    settings: {},
  };
  const change = {
    id: "c1",
    title: "Blocked merge",
    repo: REPO,
    branch: "hq/app/blocked",
    prNumber: 8,
    sha: "sha-1",
    status: "ready",
    checks: [],
    plan: null,
  };

  await assert.rejects(
    () => mergeFor("u1", change, product, { sha: "sha-1", anyway: true }),
    (err) => err.statusCode === 409,
  );
  assert.equal(mergeAttempts, 1);
  assert.equal(notMergedCalled, true);
});

test("coding.send explains missing GitHub Workflows permission when committing .github/workflows/*", async () => {
  const { fake, product, coding, makeChange, cleanup } = setupCoding(
    { ".github/workflows/ci.yml": "name: CI\n" },
    (client) => ({
      ...client,
      commit: async () => {
        const err = new Error("GitHub answered 404: Not Found");
        err.answered = 404;
        throw err;
      },
    }),
  );
  try {
    const baseSha = fake.refs.get("main");
    const ch = makeChange("hq/app/workflow-perm");
    await assert.rejects(
      () =>
        coding.send(ch, product, "u1", {
          claim: ch.claim,
          baseSha,
          parentSha: baseSha,
          title: "Update CI",
          what: "Speeds up CI",
          workspaceFiles: [
            {
              path: ".github/workflows/ci.yml",
              action: "upsert",
              encoding: "utf8",
              content: "name: CI\n# updated\n",
            },
          ],
        }),
      (err) =>
        err.statusCode === 403 &&
        /Workflows: Read and write/.test(err.message) &&
        /\.github\/workflows\/ci\.yml/.test(err.message),
    );
  } finally {
    cleanup();
  }
});
