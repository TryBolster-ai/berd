import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { BrowserSessionBroker } from "../services/browserSessionBroker.mjs";
import {
  classifyToolRisk,
  OrgGovernanceService,
  resolveEscalationPath,
} from "../services/orgGovernanceService.mjs";
import { RoutineEngine } from "../services/routineEngine.mjs";

async function makeTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-org-gov-"));
  const db = new UnifiedDbAdapter({
    sqlitePath: path.join(dir, "hq.db"),
  });
  await db.init();
  return {
    db,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("resolveEscalationPath walks agent->agent->person and survives cycles", () => {
  const workspace = {
    people: [
      { id: "alex", name: "Alex Chen", handle: "@alex", reportsTo: null },
      {
        id: "samira",
        name: "Samira Patel",
        handle: "@samira",
        reportsTo: "alex",
      },
    ],
    agents: [
      { id: "bolton", name: "Bolton", handle: "@bolton", reportsTo: "alex" },
      { id: "coder", name: "Coder", handle: "@coder", reportsTo: "samira" },
      { id: "qa", name: "QA", handle: "@qa", reportsTo: "coder" },
      { id: "loopA", name: "LoopA", handle: "@loopA", reportsTo: "loopB" },
      { id: "loopB", name: "LoopB", handle: "@loopB", reportsTo: "loopA" },
    ],
  };

  const qaRes = resolveEscalationPath(workspace, "qa");
  assert.equal(qaRes.ownerId, "samira");
  assert.deepEqual(
    qaRes.path.map((p) => p.id),
    ["qa", "coder", "samira"],
  );

  // Cycle falls back cleanly to root human without hanging
  const cycleRes = resolveEscalationPath(workspace, "loopA");
  assert.equal(cycleRes.ownerId, "alex");
});

test("OrgGovernanceService enforces financial hard-lock and scoped grants", async () => {
  const { db, cleanup } = await makeTempDb();
  try {
    const gov = new OrgGovernanceService({ db });
    const policy = await gov.getPolicy();
    assert.equal(policy.financial, "ask");

    await assert.rejects(
      () => gov.setTierPolicy("financial", "auto"),
      /hard-locked/i,
    );
    const updated = await gov.setTierPolicy("external", "auto");
    assert.equal(updated.external, "auto");
    assert.equal(classifyToolRisk("stripe.refund"), "financial");

    await assert.rejects(
      () =>
        gov.createGrant({
          scope: "#finance",
          toolName: "stripe_refund",
          grantedBy: "Alex",
        }),
      /disabled for financial/i,
    );

    const workspace = {
      people: [{ id: "alex", name: "Alex Chen", handle: "@alex" }],
      agents: [
        { id: "sales", name: "Sales", handle: "@sales", reportsTo: "alex" },
      ],
    };

    const item = await gov.createEscalation(
      {
        originAgentId: "sales",
        scope: "#sales",
        toolName: "gmail.send_quote",
        title: "Send Birchwood quote",
      },
      workspace,
    );
    assert.equal(item.status, "pending");
    assert.equal(item.ownerId, "alex");

    // Approve + trust #sales -> creates grant, subsequent matching call auto-resolves
    const decided = await gov.decideEscalation({
      id: item.id,
      decision: "approve",
      trustScope: true,
      actorId: "alex",
      actorName: "Alex Chen",
      workspace,
    });
    assert.ok(decided.grant);

    const autoItem = await gov.createEscalation(
      {
        originAgentId: "sales",
        scope: "#sales",
        toolName: "gmail.send_quote",
        title: "Send second quote",
      },
      workspace,
    );
    assert.equal(autoItem.status, "approved");

    // Revoking grant restores pending gate
    await gov.revokeGrant(decided.grant.id);
    const gatedAgain = await gov.createEscalation(
      {
        originAgentId: "sales",
        scope: "#sales",
        toolName: "gmail.send_quote",
        title: "Send third quote",
      },
      workspace,
    );
    assert.equal(gatedAgain.status, "pending");
  } finally {
    await db.close();
    cleanup();
  }
});

test("RoutineEngine skips unchanged quiet runs without spamming channel", async () => {
  const { db, cleanup } = await makeTempDb();
  try {
    await db.exec(
      `INSERT INTO channels (id, name, description, is_private, member_ids_json, agent_ids_json, unread, linked_repos_json, files_json, memory_json, created_at)
       VALUES ('finance', 'finance', '', 0, '[]', '[]', 0, '[]', '[]', '[]', ?)`,
      [new Date().toISOString()],
    );
    await db.exec(
      `INSERT INTO routines (id, name, cron, agent, target, status, enabled, skip_quiet_runs, non_destructive)
       VALUES ('rtn-1', 'Overdue watch', '0 8 * * *', '@coo', '#finance', 'Idle', 1, 1, 1)`,
    );
    const engine = new RoutineEngine({
      db,
      modelGateway: {
        complete: async () => ({ live: true, text: "All clear." }),
      },
      brainCommit: async () => ({ commit: "abc1234" }),
    });

    const first = await engine.runRoutine("rtn-1", { triggerSource: "cron" });
    assert.equal(first.status, "ok");

    const second = await engine.runRoutine("rtn-1", { triggerSource: "cron" });
    assert.equal(second.status, "quiet");

    const msgs = await db.queryAll(
      "SELECT id FROM messages WHERE thread_key = 'finance'",
    );
    assert.equal(msgs.length, 1);
  } finally {
    await db.close();
    cleanup();
  }
});

test("BrowserSessionBroker enforces human priority on takeover and handback", () => {
  const broker = new BrowserSessionBroker({});
  const s = broker.attach({
    pageId: "ws:stripe",
    actorId: "qa",
    actorLabel: "@qa",
    source: "central",
    url: "https://dashboard.stripe.com",
  });
  assert.equal(s.control, "agent");

  broker.takeover("ws:stripe", "alex");
  const blocked = broker.updateAction({
    pageId: "ws:stripe",
    step: "Click retry",
  });
  assert.equal(blocked.blocked, true);

  broker.handback("ws:stripe");
  const resumed = broker.updateAction({
    pageId: "ws:stripe",
    step: "Click retry",
  });
  assert.equal(resumed.blocked, false);
});
