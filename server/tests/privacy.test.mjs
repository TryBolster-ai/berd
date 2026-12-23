import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
  await hq.db.exec("DELETE FROM tasks");
  await hq.db.upsertUser({ id: "dan", name: "dan", handle: "@dan" });
  hq.tokens.dan = (await hq.db.createAuthSession("dan")).token;
});
after(() => hq.close());

let count = 0;
const change = (as, collection, key, op, more = {}) =>
  hq.call("POST", "/workspace/changes", {
    as,
    body: {
      change: {
        id: `pr-${process.pid}-${count++}`,
        collection,
        key,
        op,
        ...more,
      },
    },
  });
const say = (as, threadKey, id, text) =>
  hq.call("POST", "/messages", {
    as,
    body: { threadKey, message: { id, author: as, text } },
  });
const seen = async (as) =>
  (await hq.call("GET", "/workspace", { as })).body.workspace;

test("a place cannot be named like a private conversation or brain", async () => {
  await say("ana", "dm:person:ana:ben", "pv1", "Between us");
  const value = { name: "x", private: false, memberIds: [], isBrain: true };
  for (const key of ["dm:person:ana:ben", "dm:agent:coder", "bugs ", "../x"])
    for (const collection of ["channels", "agents", "connectedRepos"]) {
      const res = await change("dan", collection, key, "create", { value });
      assert.equal(res.status, 409, `${collection} ${key}`);
    }
  assert.ok(await hq.db.getMessage("pv1"));
});

test("a workflow never reads a private conversation", async () => {
  // Stored before such names were refused.
  await hq.db.upsertChannel({
    id: "dm:person:ana:ben",
    name: "x",
    private: false,
    memberIds: [],
  });
  const res = await hq.call("GET", "/workflows?channelId=dm:person:ana:ben", {
    as: "dan",
  });
  assert.ok(!JSON.stringify(res.body).includes("Between us"));
  assert.equal(
    await hq.server.workflows.access?.canUse("dan", "dm:person:ana:ben"),
    hq.server.workflows.access ? false : undefined,
  );
  await hq.db.exec("DELETE FROM channels WHERE id = 'dm:person:ana:ben'");
});

test("a reused channel name shows nothing of the old channel", async () => {
  const make = (as, isPrivate) =>
    change(as, "channels", "layoffs", "create", {
      value: { name: "layoffs", private: isPrivate, memberIds: [as] },
    });
  assert.equal((await make("ana", true)).status, 200);
  await change("ana", "tasks", "t-exit", "create", {
    value: { title: "Notify Bob", channelId: "layoffs", assigneeId: "ana" },
  });
  await hq.db.exec(
    `INSERT INTO wf_lists (id, name, channel_id, fields_json, created_by, created_at)
     VALUES ('l-exit', 'People leaving', 'layoffs', '[]', 'ana', '2026-01-01')`,
  );
  await change("ana", "channels", "layoffs", "delete");
  assert.equal((await make("dan", false)).status, 200);
  assert.ok(!(await seen("dan")).tasks.some((t) => t.id === "t-exit"));
  const list = await hq.call("GET", "/workflows/lists/l-exit/items", {
    as: "dan",
  });
  assert.equal(list.status, 404);
});

test("work from a deleted open channel stays with whoever does it", async () => {
  await change("ana", "channels", "launch", "create", {
    value: { name: "launch", private: false, memberIds: [] },
  });
  await change("ana", "tasks", "t-keep", "create", {
    value: { title: "Ship", channelId: "launch", assigneeId: "ben" },
  });
  await change("ana", "channels", "launch", "delete");
  const task = (await seen("ben")).tasks.find((t) => t.id === "t-keep");
  assert.equal(task.channelId, null);
});

test("a removed person's live updates end", async () => {
  await change("ana", "people", "gus", "create", {
    value: { name: "Gus", handle: "@gus" },
  });
  hq.tokens.gus = (await hq.db.createAuthSession("gus")).token;
  const gus = await hq.listen("gus");
  await change("ana", "people", "gus", "delete");
  await say("ana", "bugs", "pv2", "After Gus left");
  assert.ok(!(await gus.stop()).includes("After Gus left"));
});

test("signing out ends the live updates of that session only", async () => {
  hq.tokens.dan2 = (await hq.db.createAuthSession("dan")).token;
  const first = await hq.listen("dan");
  const second = await hq.listen("dan2");
  await hq.call("POST", "/auth/logout", { as: "dan2" });
  await say("ana", "bugs", "pv3", "Still here");
  assert.ok((await first.stop()).includes("Still here"));
  assert.ok(!(await second.stop()).includes("Still here"));
});

test("a private agent run is only for whoever started it", async () => {
  const dan = await hq.listen("dan");
  const { body } = await hq.call("POST", "/oikit/workflows", {
    as: "ana",
    body: {
      agentId: "coder",
      goal: "Plan the layoffs",
      proposedTools: [
        { name: "create_task", arguments: { title: "Tell Bob" } },
      ],
    },
  });
  const id = body.workflow.id ?? body.workflow.sessionId;
  assert.ok(id);
  assert.ok(!(await dan.stop()).includes("layoffs"));
  const approvalId = body.workflow.approvals?.[0]?.id ?? "none";
  for (const [action, sent] of [
    ["approve", { approvalId }],
    ["cancel", {}],
  ]) {
    const res = await hq.call("POST", `/oikit/workflows/${id}/${action}`, {
      as: "dan",
      body: sent,
    });
    assert.equal(res.status, 404, action);
  }
  const own = await hq.call("POST", `/oikit/workflows/${id}/cancel`, {
    as: "ana",
    body: {},
  });
  assert.equal(own.status, 200);
});

test("nobody is told which private channel someone has open", async () => {
  const dan = await hq.listen("dan");
  await hq.call("POST", "/presence/heartbeat", {
    as: "ana",
    body: { channelId: "secret", activity: "In #secret", online: true },
  });
  const told = await dan.stop();
  assert.ok(told.includes("presence_updated"));
  assert.ok(!told.includes("secret"));
});

test("a routine shows only what its channel may see", async () => {
  await hq.db.exec("DELETE FROM tasks");
  const routine = (key, target) =>
    change("ana", "routines", key, "create", {
      value: { name: key, cron: "0 9 * * *", agent: "@coo", target },
    });
  await routine("r-open", "#bugs");
  await routine("r-secret", "#secret");
  await change("ana", "tasks", "t-fire", "create", {
    value: { title: "Fire Bob", channelId: "secret", assigneeId: "ana" },
  });
  const run = (as, id) =>
    hq.call("POST", `/routines/${id}/run`, { as, body: {} });
  assert.ok(
    !JSON.stringify((await run("dan", "r-open")).body).includes("Fire Bob"),
  );
  assert.equal((await run("dan", "r-secret")).status, 404);
  assert.ok(
    JSON.stringify((await run("ana", "r-secret")).body).includes("Fire Bob"),
  );
  const runs = async (as) =>
    JSON.stringify((await hq.call("GET", "/routines/runs", { as })).body);
  assert.ok(!(await runs("dan")).includes("Fire Bob"));
  assert.ok((await runs("ana")).includes("Fire Bob"));
});

test("adding someone puts them in open places, all or nothing", async () => {
  const add = (key, email) =>
    change("ana", "people", key, "create", {
      value: { name: key, handle: `@${key}`, email },
    });
  assert.equal((await add("hal", "hal@example.test")).status, 200);
  assert.equal((await add("hal2", "HAL@example.test")).status, 409);
  await change("ana", "channels", "bugs", "update", {
    lists: { memberIds: { add: ["hal2"], remove: [] } },
  });
  const { memberIds } = await hq.db.getChannel("bugs");
  assert.ok(memberIds.includes("hal"));
  assert.ok(!memberIds.includes("hal2"));
  assert.ok(!(await hq.db.getChannel("secret")).memberIds.includes("hal"));
  hq.tokens.hal = (await hq.db.createAuthSession("hal")).token;
  assert.equal((await seen("hal")).dailyNotepads.hal.length, 1);
});

test("database trouble is not answered as a mistake", async () => {
  const { transaction } = hq.db;
  hq.db.transaction = async () => {
    throw new Error("Connection terminated unexpectedly");
  };
  const res = await change("ana", "tasks", "t-db", "create", {
    value: { title: "Kept" },
  });
  hq.db.transaction = transaction;
  assert.equal(res.status, 503);
});
