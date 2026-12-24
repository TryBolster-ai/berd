import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { standInModel } from "./standInModel.mjs";

/* What an agent starts from is readable by everyone who can read its answer. */

// Brains are kept in one place for all servers of a process, so it is chosen before
// the server is loaded.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-brains-"));
process.env.BOLSTER_HQ_DATA_DIR = dataDir;
const { startServer } = await import("./helpers.mjs");

let hq;
let model;

const brain = (id, members) =>
  hq.db.exec(
    `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, member_ids_json)
     VALUES (?, ?, 'v', '', 'main', '', '', 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET is_private = excluded.is_private, member_ids_json = excluded.member_ids_json, is_brain = 1`,
    [id, `co/${id}`, members ? 1 : 0, JSON.stringify(members ?? [])],
  );
const agent = (id, members) =>
  hq.db.exec(
    `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json, status, unread, task, pos_x, pos_y)
     VALUES (?, ?, ?, 'Claude Code', ?, ?, 'idle', 0, 'Help', 0, 0)
     ON CONFLICT(id) DO UPDATE SET is_private = excluded.is_private, member_ids_json = excluded.member_ids_json`,
    [id, `@${id}`, id, members ? 1 : 0, JSON.stringify(members ?? [])],
  );

before(async () => {
  hq = await startServer();
  model = standInModel();
  await hq.db.upsertChannel({
    ...(await hq.db.getChannel("secret")),
    id: "pair",
    name: "pair",
    memberIds: ["ana", "ben"],
  });
  await agent("coder", null);
  await agent("helper", ["ana"]);
  for (const [id, members] of [
    ["brain-open", null],
    ["brain-both", ["ana", "ben"]],
    ["brain-ana", ["ana"]],
  ]) {
    await brain(id, members);
    const saved = await hq.call("POST", "/brain/remember", {
      as: "ana",
      body: {
        repoId: id,
        relPath: `${id}/severance.md`,
        title: "Severance",
        content: `Severance words of ${id}`,
      },
    });
    assert.equal(saved.status, 200);
  }
});
after(async () => {
  model.leave();
  await hq.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => model.forget());

/** The brains whose documents are in what the model was sent. */
const brainsIn = (sent) =>
  ["brain-open", "brain-both", "brain-ana"].filter((id) =>
    JSON.stringify(sent).includes(id),
  );
const ask = async (as, threadKey, agentId = "coder") => {
  model.forget();
  model.answers = ["Done"];
  const res = await fetch(`${hq.base}/agent-plugins/turn/stream`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
    body: JSON.stringify({ agentId, threadKey, prompt: "Our severance words" }),
  });
  assert.match(await res.text(), /event: done/);
  assert.equal(model.requests.length, 1);
  return brainsIn(model.requests);
};

test("in an open channel an agent uses only what everyone may read", async () => {
  assert.deepEqual(await ask("ana", "bugs"), ["brain-open"]);
});

test("in a private channel it also uses what all its members may read", async () => {
  assert.deepEqual(await ask("ana", "pair"), ["brain-open", "brain-both"]);
  assert.deepEqual(await ask("ana", "secret"), [
    "brain-open",
    "brain-both",
    "brain-ana",
  ]);
});

test("between two people it uses what both may read", async () => {
  assert.deepEqual(await ask("ana", "dm:person:ana:ben"), [
    "brain-open",
    "brain-both",
  ]);
});

test("alone with an agent it uses everything the person may read", async () => {
  // Also with an agent that everyone may use, as each has their own chat with it.
  for (const agentId of ["coder", "helper"])
    assert.deepEqual(
      await ask("ana", `dm:to-agent:${agentId}:ana`, agentId),
      ["brain-open", "brain-both", "brain-ana"],
      agentId,
    );
});

test("an answer for an unknown place, or one closed to who asks, is for everyone", async () => {
  for (const key of [
    "",
    "nowhere",
    "dm:person:ben",
    "dm:person:ben:cleo",
    "dm:to-agent:coder:ben",
    "dm:agent:coder",
  ])
    assert.deepEqual(await ask("ana", key), ["brain-open"], key);
  assert.deepEqual(await ask("ben", "secret"), ["brain-open"]);
  model.answers = ["Done"];
  await hq.call("POST", "/agents/coder/invoke", {
    as: "ana",
    body: { prompt: "Our severance words" },
  });
  assert.deepEqual(brainsIn(model.requests.slice(-1)), ["brain-open"]);
});

test("an agent that asks another one keeps to the same readers", async () => {
  // The one that asked gets what it was told, and answers with that.
  model.answers = ["[[call: @helper | Our severance words]]", "Done", "Done"];
  const { body } = await hq.call("POST", "/agents/coder/invoke", {
    as: "ana",
    body: { prompt: "Our severance words", threadKey: "pair" },
  });
  assert.equal(body.toolTrace.delegatedCalls[0].text, "Done");
  assert.deepEqual(model.requests.map(brainsIn), [
    ["brain-open", "brain-both"],
    ["brain-open", "brain-both"],
    ["brain-open", "brain-both"],
  ]);
});

test("a run that is posted in a channel names only what its readers may open", async () => {
  const run = async (more) => {
    model.forget();
    model.answers = ["Child", "Done"];
    const { body } = await hq.call("POST", "/oikit/workflows", {
      as: "ana",
      body: {
        agentId: "coder",
        goal: "Look up severance",
        channelId: "bugs",
        subagents: ["helper"],
        ...more,
      },
    });
    assert.equal(body.workflow.status, "completed");
    assert.equal(model.requests.length, 2);
    return model.requests.map(brainsIn);
  };
  const open = ["brain-open"];
  const all = ["brain-open", "brain-both", "brain-ana"];
  assert.deepEqual(await run({ postToChannel: true }), [open, open]);
  // Only whoever started it can read one that is not posted.
  assert.deepEqual(await run({ postToChannel: false }), [all, all]);
});

test("an agent in a workflow uses only what everyone may read", async () => {
  const { registry } = hq.server.workflows;
  model.answers = ["Done"];
  await registry.action("hq", "ask_agent").run({
    input: { agentId: "coder", prompt: "Our severance words" },
    workflow: { ownerId: "ana", channelId: "secret" },
  });
  assert.deepEqual(brainsIn(model.requests), ["brain-open"]);
});

test("an agent on someone's computer that may use no brain gets nothing", async () => {
  // The app says which brains count, see brainIdsForAnswer. None is not all of them.
  const search = async (allowedRepoIds) =>
    (
      await hq.call("POST", "/brain/search", {
        as: "ana",
        body: { query: "severance", allowedRepoIds },
      })
    ).body.hits.map((h) => h.repoId);
  assert.deepEqual(await search([]), []);
  assert.deepEqual(await search(["brain-both", "nowhere"]), ["brain-both"]);
  // A person who searches for themselves names none.
  assert.equal((await search(undefined)).length, 3);
});
