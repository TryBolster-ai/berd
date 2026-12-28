import assert from "node:assert/strict";
import { test } from "node:test";
import { createCoding } from "../products/coding.mjs";
import { createGitHub } from "../products/github.mjs";
import { createFakeGitHub } from "./fakeGitHub.mjs";

const REPO = "example/app";

function setupHarness(initialFiles, wrapClient = (c) => c) {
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
  const coding = createCoding({
    store: {
      personOf: async () => ({ name: "tester", email: "tester@example.test" }),
      change: async () => null,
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
      offer: async (_next, { sha }) => ({
        number: 1,
        html_url: `https://github.com/${REPO}/pull/1`,
        sha,
      }),
    },
    look: async () => {},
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

test("sync and send 3-way merge when client.filesAt() returns a Map", async () => {
  const baseText = "line 1\nline 2\nline 3\nline 4\nline 5\n";
  const { fake, product, coding, makeChange, cleanup } = setupHarness({
    "src/Board.tsx": baseText,
  });
  try {
    const baseSha = fake.refs.get("main");
    fake.commit(
      "main",
      { "src/Board.tsx": "line 1 main\nline 2\nline 3\nline 4\nline 5\n" },
      "main edit",
    );

    const change1 = makeChange("hq/app/sync-clean");
    const syncRes = await coding.sync(change1, product, "u1", {
      claim: change1.claim,
      baseSha,
      parentSha: baseSha,
      workspaceFiles: [
        {
          path: "src/Board.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "line 1\nline 2\nline 3\nline 4\nline 5 local\n",
        },
      ],
    });
    assert.equal(syncRes.synced, true);
    assert.deepEqual(syncRes.conflicts, []);
    assert.equal(
      fake.filesOn(change1.branch).get("src/Board.tsx"),
      "line 1 main\nline 2\nline 3\nline 4\nline 5 local\n",
    );

    const change2 = makeChange("hq/app/sync-conflict");
    const syncConflict = await coding.sync(change2, product, "u1", {
      claim: change2.claim,
      baseSha,
      parentSha: baseSha,
      workspaceFiles: [
        {
          path: "src/Board.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "line 1 local\nline 2\nline 3\nline 4\nline 5\n",
        },
      ],
    });
    assert.equal(syncConflict.synced, true);
    assert.deepEqual(syncConflict.conflicts, ["src/Board.tsx"]);
    assert.match(
      fake.filesOn(change2.branch).get("src/Board.tsx"),
      /<<<<<<< local/,
    );

    const change3 = makeChange("hq/app/send-clean");
    const sendRes = await coding.send(change3, product, "u1", {
      claim: change3.claim,
      baseSha,
      parentSha: baseSha,
      title: "Clean merge",
      what: "Merges cleanly",
      workspaceFiles: [
        {
          path: "src/Board.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "line 1\nline 2\nline 3\nline 4\nline 5 local\n",
        },
      ],
    });
    assert.ok(sendRes.sha);
    assert.equal(
      fake.filesOn(change3.branch).get("src/Board.tsx"),
      "line 1 main\nline 2\nline 3\nline 4\nline 5 local\n",
    );

    const change4 = makeChange("hq/app/send-conflict");
    await assert.rejects(
      () =>
        coding.send(change4, product, "u1", {
          claim: change4.claim,
          baseSha,
          parentSha: baseSha,
          title: "Conflict",
          what: "Should conflict",
          workspaceFiles: [
            {
              path: "src/Board.tsx",
              action: "upsert",
              encoding: "utf8",
              content: "line 1 local\nline 2\nline 3\nline 4\nline 5\n",
            },
          ],
        }),
      (err) => err.statusCode === 409 && /Merge conflict/.test(err.message),
    );
  } finally {
    cleanup();
  }
});

test("sync and send handle null from client.filesAt() without clobbering main", async () => {
  const baseText = "line 1\nline 2\nline 3\n";
  const { fake, product, coding, makeChange, cleanup } = setupHarness(
    { "src/Board.tsx": baseText },
    (client) => ({ ...client, filesAt: async () => null }),
  );
  try {
    const baseSha = fake.refs.get("main");
    fake.commit(
      "main",
      { "src/Board.tsx": "line 1 main\nline 2\nline 3\n" },
      "main edit",
    );

    const change1 = makeChange("hq/app/sync-null");
    const syncRes = await coding.sync(change1, product, "u1", {
      claim: change1.claim,
      baseSha,
      parentSha: baseSha,
      workspaceFiles: [
        {
          path: "src/Board.tsx",
          action: "upsert",
          encoding: "utf8",
          content: "line 1\nline 2\nline 3 local\n",
        },
      ],
    });
    assert.deepEqual(syncRes.conflicts, ["src/Board.tsx"]);
    assert.equal(
      fake.filesOn(change1.branch).get("src/Board.tsx"),
      "line 1 main\nline 2\nline 3\n",
    );

    const change2 = makeChange("hq/app/send-null");
    await assert.rejects(
      () =>
        coding.send(change2, product, "u1", {
          claim: change2.claim,
          baseSha,
          parentSha: baseSha,
          title: "Truncated tree",
          what: "Should report conflict",
          workspaceFiles: [
            {
              path: "src/Board.tsx",
              action: "upsert",
              encoding: "utf8",
              content: "line 1\nline 2\nline 3 local\n",
            },
          ],
        }),
      (err) => err.statusCode === 409 && /Merge conflict/.test(err.message),
    );
  } finally {
    cleanup();
  }
});
