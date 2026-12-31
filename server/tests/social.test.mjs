import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { OrgGovernanceService } from "../services/orgGovernanceService.mjs";
import { createSocial } from "../social/index.mjs";

async function setupSocialEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-social-"));
  const db = new UnifiedDbAdapter({ sqlitePath: path.join(dir, "hq.db") });
  await db.init();
  // Seed minimal users/agents for orgGovernance & roster
  const now = new Date().toISOString();
  await db.exec(
    `INSERT OR IGNORE INTO users (id, name, handle, role, initials, reports_to, created_at)
     VALUES
      ('priya', 'Priya Patel', '@priya', 'CEO', 'PP', NULL, ?),
      ('sarah', 'Sarah Chen', '@sarah', 'Lead engineer', 'SC', 'priya', ?),
      ('elena', 'Elena Brooks', '@elena', 'Growth', 'EB', 'priya', ?),
      ('marcus', 'Marcus Reed', '@marcus', 'Field ops', 'MR', 'priya', ?)`,
    [now, now, now, now],
  );

  const broadcasts = [];
  const orgGovernance = new OrgGovernanceService({
    db,
    broadcastEvent: (ev, data) => broadcasts.push({ ev, data }),
  });

  const social = createSocial({
    adapter: db,
    readBody: async (req) => req._body ?? {},
    orgGovernance,
    broadcast: (ev, data) => broadcasts.push({ ev, data }),
  });
  await social.ensureSchema();

  const call = (method, pathname, body, userId = "sarah") =>
    social.handleRoute({
      req: { method, _body: body },
      pathname,
      auth: { userId },
    });

  return {
    db,
    orgGovernance,
    social,
    call,
    broadcasts,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("Private per-user socials stay strictly redacted from manager roster", async () => {
  const { call, cleanup } = await setupSocialEnv();
  try {
    // Employee Sarah updates her private handle + voice rule
    const accRes = await call(
      "PATCH",
      "/api/v1/social/me/accounts/instagram",
      { connected: true, handle: "@sarah_secret_personal_ig" },
      "sarah",
    );
    assert.equal(accRes.status, 200);
    assert.ok(
      accRes.body.profile.accounts.some(
        (a) =>
          a.platform === "instagram" &&
          a.handle === "@sarah_secret_personal_ig",
      ),
    );

    const voiceRes = await call(
      "PATCH",
      "/api/v1/social/me/voice",
      { addRule: "Never mention my secret pet project" },
      "sarah",
    );
    assert.equal(voiceRes.status, 200);

    // Manager Elena loads the hub & roster
    const listRes = await call("GET", "/api/v1/social", undefined, "elena");
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.hubs.length >= 1);
    const hubId = listRes.body.hubs[0].id;

    const hubRes = await call(
      "GET",
      `/api/v1/social/${hubId}`,
      undefined,
      "elena",
    );
    assert.equal(hubRes.status, 200);
    const rosterJson = JSON.stringify(hubRes.body.roster);

    // Privacy invariant: private employee handles and raw voice rules NEVER appear in roster
    assert.equal(rosterJson.includes("@sarah_secret_personal_ig"), false);
    assert.equal(
      rosterJson.includes("Never mention my secret pet project"),
      false,
    );
    const sarahRow = hubRes.body.roster.find((r) => r.id === "sarah");
    assert.ok(sarahRow);
    assert.ok(sarahRow.connectedPlatforms.includes("instagram"));
    assert.ok(sarahRow.voiceRuleCount >= 4);
  } finally {
    cleanup();
  }
});

test("Voice Memory learns rules from employee edits & research engine mutates lifecycle", async () => {
  const { call, cleanup } = await setupSocialEnv();
  try {
    const listRes = await call("GET", "/api/v1/social", undefined, "sarah");
    const hubId = listRes.body.hubs[0].id;

    // Seed a post with buzzword + exclamation, then edit it cleanly as Sarah
    const created = await call(
      "POST",
      `/api/v1/social/${hubId}/posts`,
      {
        personId: "sarah",
        platform: "linkedin",
        text: "Our revolutionary estimator saves hours!",
      },
      "elena",
    );
    assert.equal(created.status, 201);
    const pid = created.body.post.id;

    const edited = await call(
      "PATCH",
      `/api/v1/social/${hubId}/posts/${pid}`,
      { text: "Our estimator saves contractors 4 hours every Sunday" },
      "sarah",
    );
    assert.equal(edited.status, 200);
    assert.ok(edited.body.learnedRule);

    const meRes = await call("GET", "/api/v1/social/me", undefined, "sarah");
    assert.ok(meRes.body.profile.voiceRules.includes(edited.body.learnedRule));

    // Research scan adds a new rising format
    const scanRes = await call(
      "POST",
      `/api/v1/social/${hubId}/research/scan`,
      {},
      "elena",
    );
    assert.equal(scanRes.status, 200);
    assert.ok(scanRes.body.created);
    assert.equal(scanRes.body.created.lifecycle, "new");

    // Watchlist outlier extraction adds both format & hook
    const extRes = await call(
      "POST",
      `/api/v1/social/${hubId}/watchlist/w1/extract`,
      {},
      "elena",
    );
    assert.equal(extRes.status, 201);
    assert.equal(extRes.body.format.lifecycle, "new");
    assert.equal(extRes.body.hook.tag, "Outlier");

    // Retire stale format
    const retRes = await call(
      "PATCH",
      `/api/v1/social/${hubId}/formats/f5`,
      { lifecycle: "retired" },
      "elena",
    );
    assert.equal(retRes.status, 200);
    assert.equal(
      retRes.body.hub.formats.find((f) => f.id === "f5").lifecycle,
      "retired",
    );
  } finally {
    cleanup();
  }
});

test("Assigned posts escalate to target employee's Needs you and publish resolves to Handled", async () => {
  const { call, orgGovernance, db, cleanup } = await setupSocialEnv();
  try {
    const listRes = await call("GET", "/api/v1/social", undefined, "elena");
    const hubId = listRes.body.hubs[0].id;

    // Assign post to Sarah
    const postRes = await call(
      "POST",
      `/api/v1/social/${hubId}/posts`,
      {
        personId: "sarah",
        platform: "linkedin",
        whenLabel: "Today at 3:00 PM",
        firstComment: "https://bolsterbuilt.com/demo",
        text: "Shipped instant deposit confirmation inside interactive quotes.",
      },
      "elena",
    );
    assert.equal(postRes.status, 201);
    assert.ok(postRes.body.escalation?.id);
    assert.equal(postRes.body.escalation.ownerId, "sarah");
    assert.equal(postRes.body.escalation.category, "social");

    const people = await db.queryAll(
      "SELECT id, name, handle, reports_to FROM users",
    );
    const ws = {
      people: people.map((p) => ({
        id: p.id,
        name: p.name,
        handle: p.handle,
        reportsTo: p.reports_to,
      })),
      agents: [],
    };
    const before = await orgGovernance.listNeedsYou(ws);
    assert.ok(
      before.pending.some(
        (i) => i.id === postRes.body.escalation.id && i.ownerId === "sarah",
      ),
    );

    // Sarah publishes via Bolton -> moves escalation to Handled
    const pubRes = await call(
      "POST",
      `/api/v1/social/${hubId}/posts/${postRes.body.post.id}/publish`,
      {},
      "sarah",
    );
    assert.equal(pubRes.status, 200);
    const after = await orgGovernance.listNeedsYou(ws);
    assert.equal(
      after.pending.some((i) => i.id === postRes.body.escalation.id),
      false,
    );
    assert.ok(after.handled.some((i) => i.id === postRes.body.escalation.id));

    // Anti-pod overlap warning exists on starter seed & fix-overlap clears it
    const hubCheck = await call(
      "GET",
      `/api/v1/social/${hubId}`,
      undefined,
      "elena",
    );
    const overlap = hubCheck.body.hub.posts.find(
      (p) => p.id === "sp-elena-overlap",
    );
    assert.ok(overlap?.similarityWarning);

    const fixed = await call(
      "POST",
      `/api/v1/social/${hubId}/posts/sp-elena-overlap/fix-overlap`,
      {},
      "elena",
    );
    assert.equal(fixed.status, 200);
    assert.equal(
      fixed.body.hub.posts.find((p) => p.id === "sp-elena-overlap")
        .similarityWarning,
      null,
    );

    // Repurpose generates 3 staggered posts with zero similarity overlaps
    const rep = await call(
      "POST",
      `/api/v1/social/${hubId}/repurpose`,
      {
        kind: "PR",
        input: "PR #512: instant e-sign deposits inside iPad estimates",
      },
      "elena",
    );
    assert.equal(rep.status, 201);
    assert.equal(rep.body.created.length, 3);
    assert.equal(
      rep.body.hub.posts.filter((p) => Boolean(p.similarityWarning)).length,
      0,
    );

    // Multiple same-day overlaps all clear to 0 after fixing each
    const dupA = await call(
      "POST",
      `/api/v1/social/${hubId}/posts`,
      {
        personId: "sarah",
        platform: "linkedin",
        day: "Thu",
        time: "10:00a",
        text: "Builders stop losing weekend hours when interactive quote upgrades close kitchen remodels quickly",
      },
      "elena",
    );
    const dupB = await call(
      "POST",
      `/api/v1/social/${hubId}/posts`,
      {
        personId: "priya",
        platform: "linkedin",
        day: "Thu",
        time: "10:15a",
        text: "Builders stop losing weekend hours when interactive quote upgrades close kitchen remodels quickly",
      },
      "elena",
    );
    assert.ok(
      dupB.body.hub.posts.find((p) => p.id === dupA.body.post.id)
        ?.similarityWarning,
    );
    assert.ok(
      dupB.body.hub.posts.find((p) => p.id === dupB.body.post.id)
        ?.similarityWarning,
    );
    await call(
      "POST",
      `/api/v1/social/${hubId}/posts/${dupA.body.post.id}/fix-overlap`,
      {},
      "elena",
    );
    const cleared = await call(
      "POST",
      `/api/v1/social/${hubId}/posts/${dupB.body.post.id}/fix-overlap`,
      {},
      "elena",
    );
    assert.equal(
      cleared.body.hub.posts.filter((p) => Boolean(p.similarityWarning)).length,
      0,
    );
  } finally {
    cleanup();
  }
});

test("Social MCP agent tools query research, add formats, and queue posts", async () => {
  const { social, cleanup } = await setupSocialEnv();
  try {
    const byName = new Map(social.agentTools.map((t) => [t.name, t]));
    const research = await byName.get("social_get_research").run({});
    assert.ok(research.hubId);
    assert.ok(research.formats.length >= 4);

    const added = await byName.get("social_create_format").run({
      hubId: research.hubId,
      name: "Annotated teardown card",
      platforms: ["linkedin", "x"],
      spec: "Side-by-side metric comparison",
    });
    assert.equal(added.ok, true);
    assert.equal(added.format.lifecycle, "new");

    const queued = await byName.get("social_assign_post").run({
      hubId: research.hubId,
      personId: "sarah",
      platform: "linkedin",
      text: "New benchmark from 40 builders this morning.",
      firstComment: "https://bolsterbuilt.com/demo",
    });
    assert.equal(queued.ok, true);
    assert.equal(queued.post.status, "assigned");
  } finally {
    cleanup();
  }
});
