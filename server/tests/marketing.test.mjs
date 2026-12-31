import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { UnifiedDbAdapter } from "../db/adapter.mjs";
import { createMarketing } from "../marketing/index.mjs";
import { signS3PutRequest } from "../marketing/mediaStorage.mjs";
import { OrgGovernanceService } from "../services/orgGovernanceService.mjs";

async function makeTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-mkt-test-"));
  const adapter = new UnifiedDbAdapter({
    sqlitePath: path.join(dir, "test.db"),
  });
  await adapter.init();
  const now = new Date().toISOString();
  await adapter.exec(
    `INSERT INTO users (id, name, handle, role, initials, reports_to, created_at)
     VALUES ('priya', 'Priya Patel', '@priya', 'CEO', 'PP', NULL, ?),
            ('elena', 'Elena Brooks', '@elena', 'Growth', 'EB', 'priya', ?)`,
    [now, now],
  );
  await adapter.exec(
    `INSERT INTO agents (id, handle, name, harness, reports_to)
     VALUES ('coo', '@coo', 'COO', 'Goose', 'priya'),
            ('finance', '@finance', 'Finance', 'Goose', 'coo'),
            ('marketing', '@marketing', 'Marketing', 'Goose', 'elena'),
            ('ads-optimizer', '@ads-optimizer', 'Ads Optimizer', 'Goose', 'marketing')`,
  );
  return { adapter, dir };
}

test("Marketing hub provisions starter factory, iterates creatives, evaluates rules, and gates affiliate payouts", async () => {
  const { adapter, dir } = await makeTempDb();
  try {
    const events = [];
    const orgGovernance = new OrgGovernanceService({
      db: adapter,
      broadcastEvent: (type, data) => events.push({ type, data }),
    });
    const secrets = new Map();
    const vault = {
      setSecret: async (s) => secrets.set(s.handle, s),
    };
    const marketing = createMarketing({
      adapter,
      vault,
      readBody: async (req) => req.body || {},
      orgGovernance,
      broadcast: (type, data) => events.push({ type, data }),
    });
    await marketing.ensureSchema();

    // 1. Auto-provisions default starter Growth & Ad Factory hub
    const listRes = await marketing.handleRoute({
      req: { method: "GET" },
      pathname: "/api/v1/marketing",
      auth: { userId: "elena" },
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.hubs.length, 1);
    const hubId = listRes.body.hubs[0].id;
    assert.ok(listRes.body.hubs[0].connectedPlatforms.includes("meta"));
    assert.ok(listRes.body.hubs[0].connectedPlatforms.includes("bing"));
    assert.ok(listRes.body.hubs[0].connectedPlatforms.includes("x"));

    // 2. Connect LinkedIn account — stores token encrypted in Vault
    const accRes = await marketing.handleRoute({
      req: {
        method: "POST",
        body: {
          platform: "linkedin",
          accountId: "li_99402",
          accessToken: "secret_tok_123",
          capiEnabled: true,
        },
      },
      pathname: `/api/v1/marketing/${hubId}/accounts`,
      auth: { userId: "elena" },
    });
    assert.equal(accRes.status, 200);
    assert.equal(accRes.body.account.status, "connected");
    assert.ok(secrets.has(`vault://marketing/${hubId}/linkedin`));

    // 3. Iterate hidden gem creative (cr-2 -> child v2 in script stage)
    const iterRes = await marketing.handleRoute({
      req: { method: "POST", body: { mode: "hook_swap" } },
      pathname: `/api/v1/marketing/${hubId}/creatives/cr-2/iterate`,
      auth: { userId: "elena" },
    });
    assert.equal(iterRes.status, 201);
    assert.equal(iterRes.body.creative.parentId, "cr-2");
    assert.equal(iterRes.body.creative.stage, "script");

    // 4. Evaluate cross-channel rules (kills AD-121 bleeder, flags winners, spawns fatigue refresh)
    const evalRes = await marketing.handleRoute({
      req: { method: "POST", body: {} },
      pathname: `/api/v1/marketing/${hubId}/rules/evaluate`,
      auth: { userId: "elena" },
    });
    assert.equal(evalRes.status, 200);
    assert.ok(evalRes.body.run.triggered >= 2);
    const killed = evalRes.body.hub.creatives.find((c) => c.id === "cr-6");
    assert.equal(killed.stage, "killed");

    // 5. Queue affiliate payout -> routes to Org Chart Needs You as hard-locked financial approval
    const payRes = await marketing.handleRoute({
      req: { method: "POST", body: {} },
      pathname: `/api/v1/marketing/${hubId}/partners/pt-1/payout`,
      auth: { userId: "elena" },
    });
    assert.equal(payRes.status, 201);
    assert.equal(payRes.body.escalation.financial, true);
    assert.equal(payRes.body.escalation.ownerId, "priya");
    assert.equal(payRes.body.escalation.status, "pending");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeMockRes() {
  let status = 200;
  const headers = {};
  const chunks = [];
  let finished;
  const done = new Promise((resolve) => {
    finished = resolve;
  });
  return {
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    writeHead(s, h = {}) {
      status = s;
      for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v;
    },
    write(chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    },
    end(chunk) {
      if (chunk) this.write(chunk);
      finished();
    },
    on() {},
    once() {},
    emit() {},
    async result() {
      await done;
      return { status, headers, body: Buffer.concat(chunks) };
    },
  };
}

test("Marketing 9.5/10 engines: media upload, timecode comments, AI gen, bulk launch, live pixel & external portals", async () => {
  const { adapter, dir } = await makeTempDb();
  try {
    const orgGovernance = new OrgGovernanceService({
      db: adapter,
      broadcastEvent: () => {},
    });
    const marketing = createMarketing({
      adapter,
      vault: { setSecret: async () => {}, getSecret: async () => null },
      readBody: async (req) => req.body || {},
      orgGovernance,
      broadcast: () => {},
      dataDir: dir,
    });
    await marketing.ensureSchema();

    const listRes = await marketing.handleRoute({
      req: { method: "GET" },
      pathname: "/api/v1/marketing",
      auth: { userId: "elena" },
    });
    const hubId = listRes.body.hubs[0].id;
    const hubRes = await marketing.handleRoute({
      req: { method: "GET" },
      pathname: `/api/v1/marketing/${hubId}`,
      auth: { userId: "elena" },
    });
    const hub = hubRes.body.hub;
    assert.ok(hub.campaigns[0].adSets.length >= 2);
    assert.ok(hub.creatives[0].shareToken.startsWith("cr_"));
    assert.ok(hub.creatives[0].retention.length >= 4);
    assert.ok(hub.partners[0].portalToken.startsWith("pt_"));

    // 1. Frame-accurate timecode comment + resolve
    const cmRes = await marketing.handleRoute({
      req: {
        method: "POST",
        body: { sec: 4, text: "Swap caption font", author: "Elena" },
      },
      pathname: `/api/v1/marketing/${hubId}/creatives/cr-1/comments`,
      auth: { userId: "elena" },
    });
    assert.equal(cmRes.status, 201);
    assert.equal(cmRes.body.comment.sec, 4);

    // 2. 1-Click AI hook & multi-ratio variant generator
    const genRes = await marketing.handleRoute({
      req: { method: "POST", body: {} },
      pathname: `/api/v1/marketing/${hubId}/creatives/cr-1/generate`,
      auth: { userId: "elena" },
    });
    assert.equal(genRes.status, 201);
    assert.equal(genRes.body.generated, 3);
    assert.ok(genRes.body.ratios.includes("1:1"));

    // 3. AdManage-style bulk launch over budget cap -> escalates to Needs you
    const bulkRes = await marketing.handleRoute({
      req: {
        method: "POST",
        body: {
          platforms: ["meta", "tiktok"],
          ratios: ["9:16", "4:5"],
          dailyBudgetUsd: 350,
        },
      },
      pathname: `/api/v1/marketing/${hubId}/creatives/cr-1/bulk-launch`,
      auth: { userId: "elena" },
    });
    assert.equal(bulkRes.status, 201);
    assert.equal(bulkRes.body.campaignsCreated, 2);
    assert.equal(bulkRes.body.needsApproval, true);
    assert.ok(bulkRes.body.escalation);

    // 4. External Creator Portal HTML + zero-login raw media upload + public file serve
    const creatorToken = hub.creatives[0].shareToken;
    const portalRes = makeMockRes();
    const handledHtml = await marketing.handlePublicRoute({
      req: { method: "GET", headers: {} },
      res: portalRes,
      pathname: `/api/v1/marketing/public/creative/${creatorToken}`,
      url: new URL(
        `http://127.0.0.1:4152/api/v1/marketing/public/creative/${creatorToken}`,
      ),
      requestOrigin: "http://127.0.0.1:4152",
    });
    assert.equal(handledHtml, true);
    const htmlOut = await portalRes.result();
    assert.equal(htmlOut.status, 200);
    assert.ok(htmlOut.body.toString("utf8").includes(hub.creatives[0].code));

    const fakePng = Buffer.from([
      137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4,
    ]).toString("base64");
    const upRes = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: {},
        body: {
          filename: "take1.png",
          mimeType: "image/png",
          dataBase64: fakePng,
        },
      },
      res: upRes,
      pathname: `/api/v1/marketing/public/creative/${creatorToken}/upload`,
      url: new URL(
        `http://127.0.0.1:4152/api/v1/marketing/public/creative/${creatorToken}/upload`,
      ),
      requestOrigin: "http://127.0.0.1:4152",
    });
    const upOut = await upRes.result();
    assert.equal(upOut.status, 201);
    const upJson = JSON.parse(upOut.body.toString("utf8"));
    assert.equal(upJson.ok, true);
    assert.ok(upJson.media.url.startsWith("/api/v1/marketing/media/"));

    // 5. First-party pixel JS + collect click + conversion attribution (partner + campaign + CAPI)
    const pixRes = makeMockRes();
    await marketing.handlePublicRoute({
      req: { method: "GET", headers: {} },
      res: pixRes,
      pathname: "/api/v1/marketing/pixel.js",
      url: new URL(
        `http://127.0.0.1:4152/api/v1/marketing/pixel.js?hub=${hubId}`,
      ),
      requestOrigin: "http://127.0.0.1:4152",
    });
    const pixOut = await pixRes.result();
    assert.equal(pixOut.status, 200);
    assert.ok(pixOut.body.toString("utf8").includes("bolsterPixel"));

    const partnerCode = hub.partners[0].code;
    const beforeClicks = hub.partners[0].clicks;
    const beforeRev = hub.partners[0].revenueUsd;
    const colRes = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: {},
        body: {
          hubId,
          eventType: "click",
          refCode: partnerCode,
          clickId: "fb.1.123",
        },
      },
      res: colRes,
      pathname: "/api/v1/marketing/collect",
      url: new URL("http://127.0.0.1:4152/api/v1/marketing/collect"),
      requestOrigin: "http://127.0.0.1:4152",
    });
    assert.equal((await colRes.result()).status, 201);

    const convRes = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: {},
        body: {
          hubId,
          eventType: "purchase",
          refCode: partnerCode,
          utmSource: "meta",
          utmContent: "AD-104_h1",
          clickId: "fb.1.123",
          revenueUsd: 1000,
        },
      },
      res: convRes,
      pathname: "/api/v1/marketing/conversions",
      url: new URL("http://127.0.0.1:4152/api/v1/marketing/conversions"),
      requestOrigin: "http://127.0.0.1:4152",
    });
    assert.equal((await convRes.result()).status, 201);

    const afterHub = await marketing.store.get(hubId);
    assert.equal(afterHub.partners[0].clicks, beforeClicks + 1);
    assert.equal(afterHub.partners[0].revenueUsd, beforeRev + 1000);

    const evtsRes = await marketing.handleRoute({
      req: { method: "GET" },
      pathname: `/api/v1/marketing/${hubId}/events`,
      auth: { userId: "elena" },
    });
    assert.equal(evtsRes.status, 200);
    assert.ok(evtsRes.body.events.some((e) => e.eventType === "capi_forward"));

    // 6. Account sync + External Partner Portal + Scheduler cadence
    const syncRes = await marketing.handleRoute({
      req: { method: "POST", body: {} },
      pathname: `/api/v1/marketing/${hubId}/accounts/sync`,
      auth: { userId: "elena" },
    });
    assert.equal(syncRes.status, 200);
    assert.ok(syncRes.body.synced.length >= 5);

    const ptRes = makeMockRes();
    await marketing.handlePublicRoute({
      req: { method: "GET", headers: {} },
      res: ptRes,
      pathname: `/api/v1/marketing/public/partner/${hub.partners[0].portalToken}`,
      url: new URL(
        `http://127.0.0.1:4152/api/v1/marketing/public/partner/${hub.partners[0].portalToken}`,
      ),
      requestOrigin: "http://127.0.0.1:4152",
    });
    const ptOut = await ptRes.result();
    assert.equal(ptOut.status, 200);
    assert.ok(ptOut.body.toString("utf8").includes(hub.partners[0].name));

    const schedRes = await marketing.handleRoute({
      req: { method: "PATCH", body: { cadence: "hourly" } },
      pathname: `/api/v1/marketing/${hubId}/scheduler`,
      auth: { userId: "elena" },
    });
    assert.equal(schedRes.status, 200);
    assert.equal(schedRes.body.hub.commissionConfig.optimizerCadence, "hourly");

    // 7. Batch 500-ad/mo creative triage (bulk clone_v2 + approve)
    const batchRes = await marketing.handleRoute({
      req: {
        method: "POST",
        body: { ids: ["cr-1", "cr-2"], action: "clone_v2" },
      },
      pathname: `/api/v1/marketing/${hubId}/creatives/bulk`,
      auth: { userId: "elena" },
    });
    assert.equal(batchRes.status, 200);
    assert.equal(batchRes.body.affected, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Marketing 10/10 engines: OAuth, Stripe HMAC webhook + Connect auto-payout, S3 SigV4, AI media gen, batch drops & Chrome extension", async () => {
  const { adapter, dir } = await makeTempDb();
  try {
    const orgGovernance = new OrgGovernanceService({
      db: adapter,
      broadcastEvent: () => {},
    });
    const secrets = new Map();
    const vault = {
      setSecret: async (s) => secrets.set(s.handle, s),
      getSecret: async (h) => secrets.get(h) || null,
    };
    const marketing = createMarketing({
      adapter,
      vault,
      readBody: async (req) => req.body || {},
      orgGovernance,
      broadcast: () => {},
      dataDir: dir,
    });
    await marketing.ensureSchema();

    const listRes = await marketing.handleRoute({
      req: { method: "GET" },
      pathname: "/api/v1/marketing",
      auth: { userId: "elena" },
    });
    const hubId = listRes.body.hubs[0].id;
    const initialHub = await marketing.store.get(hubId);

    // 1. Live OAuth 2.0 start (with PKCE for X) + callback -> encrypted Vault storage
    const startRes = await marketing.handleRoute({
      req: {
        method: "POST",
        body: { platform: "x", callbackOrigin: "http://127.0.0.1:4152" },
      },
      pathname: `/api/v1/marketing/${hubId}/oauth/start`,
      auth: { userId: "elena" },
    });
    assert.equal(startRes.status, 200);
    assert.ok(startRes.body.state);

    const cbRes = makeMockRes();
    await marketing.handlePublicRoute({
      req: { method: "GET", headers: {} },
      res: cbRes,
      pathname: "/api/v1/marketing/oauth/callback",
      url: new URL(
        `http://127.0.0.1:4152/api/v1/marketing/oauth/callback?state=${startRes.body.state}&code=sandbox_demo_code`,
      ),
      requestOrigin: "http://127.0.0.1:4152",
    });
    assert.equal((await cbRes.result()).status, 200);
    assert.ok(secrets.has(`vault://marketing/${hubId}/x`));

    // 2. Stripe HMAC-SHA256 `invoice.paid` webhook attribution + duplicate replay protection
    const whSecret = "whsec_test_bolster_999";
    await marketing.handleRoute({
      req: {
        method: "POST",
        body: {
          kind: "stripe",
          webhookSecret: whSecret,
          secretKey: "sk_test_123",
        },
      },
      pathname: `/api/v1/marketing/${hubId}/integrations/credentials`,
      auth: { userId: "elena" },
    });

    const partnerCode = initialHub.partners[0].code;
    const beforePartnerRev = initialHub.partners[0].revenueUsd;
    const stripeBody = JSON.stringify({
      id: "evt_stripe_unique_1",
      type: "invoice.paid",
      data: {
        object: {
          id: "in_901",
          amount_paid: 50000, // $500
          currency: "usd",
          customer_email: "buyer@remodel.co",
          metadata: {
            hub_id: hubId,
            ref_code: partnerCode,
            utm_source: "meta",
            fbclid: "fb.1.777",
          },
        },
      },
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto
      .createHmac("sha256", whSecret)
      .update(`${ts}.${stripeBody}`)
      .digest("hex");

    // Reject bad signature
    const badWh = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: { "stripe-signature": `t=${ts},v1=deadbeef` },
        rawBody: stripeBody,
      },
      res: badWh,
      pathname: "/api/v1/marketing/webhooks/stripe",
      url: new URL("http://127.0.0.1:4152/api/v1/marketing/webhooks/stripe"),
      requestOrigin: "http://127.0.0.1:4152",
    });
    assert.equal((await badWh.result()).status, 400);

    // Accept verified HMAC signature
    const okWh = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: { "stripe-signature": `t=${ts},v1=${sig}` },
        rawBody: stripeBody,
      },
      res: okWh,
      pathname: "/api/v1/marketing/webhooks/stripe",
      url: new URL("http://127.0.0.1:4152/api/v1/marketing/webhooks/stripe"),
      requestOrigin: "http://127.0.0.1:4152",
    });
    const okWhOut = await okWh.result();
    assert.equal(okWhOut.status, 201);
    assert.equal(JSON.parse(okWhOut.body.toString()).signatureMode, "verified");

    // Deduplicate replay
    const dupWh = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: { "stripe-signature": `t=${ts},v1=${sig}` },
        rawBody: stripeBody,
      },
      res: dupWh,
      pathname: "/api/v1/marketing/webhooks/stripe",
      url: new URL("http://127.0.0.1:4152/api/v1/marketing/webhooks/stripe"),
      requestOrigin: "http://127.0.0.1:4152",
    });
    assert.equal(
      JSON.parse((await dupWh.result()).body.toString()).duplicate,
      true,
    );

    const afterWhHub = await marketing.store.get(hubId);
    assert.equal(afterWhHub.partners[0].revenueUsd, beforePartnerRev + 500);

    // 3. Stripe Connect automated payout execution when approved in `Needs you`
    await marketing.handleRoute({
      req: {
        method: "PATCH",
        body: { stripeConnectAccountId: "acct_1QBuildShow" },
      },
      pathname: `/api/v1/marketing/${hubId}/partners/pt-1`,
      auth: { userId: "elena" },
    });
    const payQ = await marketing.handleRoute({
      req: { method: "POST", body: {} },
      pathname: `/api/v1/marketing/${hubId}/partners/pt-1/payout`,
      auth: { userId: "elena" },
    });
    assert.equal(payQ.status, 201);
    const escId = payQ.body.escalation.id;
    const unpaidBefore = afterWhHub.partners[0].unpaidCommissionUsd;

    const decided = await orgGovernance.decideEscalation({
      id: escId,
      decision: "approve",
      actorId: "priya",
      actorName: "Priya Patel",
      workspace: {
        people: [
          {
            id: "priya",
            name: "Priya Patel",
            handle: "@priya",
            reportsTo: null,
          },
        ],
        agents: [
          {
            id: "finance",
            name: "Finance",
            handle: "@finance",
            reportsTo: "priya",
          },
        ],
      },
    });
    assert.equal(decided.status, "approved");
    assert.equal(decided.execution.payoutStatus, "paid");

    const settledHub = await marketing.store.get(hubId);
    const pt1 = settledHub.partners.find((p) => p.id === "pt-1");
    assert.equal(pt1.unpaidCommissionUsd, 0);
    assert.ok(pt1.payouts.length >= 1);
    assert.equal(pt1.payouts[0].amountUsd, unpaidBefore);

    // 4. S3/R2 SigV4 signing + Multi-file creator batch drop + AI Media Generation
    const signed = signS3PutRequest({
      bucket: "bolster-ads",
      key: "marketing/test.mp4",
      endpoint: "https://acct.r2.cloudflarestorage.com",
      region: "auto",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "SECRETEXAMPLE",
      contentType: "video/mp4",
      bodyBuffer: Buffer.from("fake-mp4"),
    });
    assert.ok(
      signed.headers.Authorization.startsWith(
        "AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/",
      ),
    );

    const fakePng = Buffer.from([
      137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4,
    ]).toString("base64");
    const batchDrop = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: {},
        body: {
          files: [
            {
              filename: "hook-a.png",
              mimeType: "image/png",
              role: "hook",
              dataBase64: fakePng,
            },
            {
              filename: "body-demo.png",
              mimeType: "image/png",
              role: "body",
              dataBase64: fakePng,
            },
          ],
        },
      },
      res: batchDrop,
      pathname: `/api/v1/marketing/public/creative/${initialHub.creatives[0].shareToken}/upload`,
      url: new URL(
        `http://127.0.0.1:4152/api/v1/marketing/public/creative/${initialHub.creatives[0].shareToken}/upload`,
      ),
      requestOrigin: "http://127.0.0.1:4152",
    });
    const dropJson = JSON.parse((await batchDrop.result()).body.toString());
    assert.equal(dropJson.ok, true);
    assert.equal(dropJson.assets.length, 2);

    const aiGenRes = await marketing.handleRoute({
      req: { method: "POST", body: { provider: "nano_banana", ratio: "9:16" } },
      pathname: `/api/v1/marketing/${hubId}/creatives/cr-1/generate-media`,
      auth: { userId: "elena" },
    });
    assert.equal(aiGenRes.status, 201);
    assert.equal(aiGenRes.body.provider, "nano_banana");
    assert.ok(aiGenRes.body.asset.url.startsWith("/api/v1/marketing/media/"));

    // 5. Chrome Extension 1-click Ad Save (reject invalid token, save with hub token)
    const badExt = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: { "x-bolster-extension-token": "wrong" },
        body: { brand: "X" },
      },
      res: badExt,
      pathname: "/api/v1/marketing/extension/save",
      url: new URL("http://127.0.0.1:4152/api/v1/marketing/extension/save"),
      requestOrigin: "http://127.0.0.1:4152",
    });
    assert.equal((await badExt.result()).status, 401);

    const okExt = makeMockRes();
    await marketing.handlePublicRoute({
      req: {
        method: "POST",
        headers: {
          "x-bolster-extension-token":
            initialHub.commissionConfig.extensionToken,
        },
        body: {
          brand: "Jobber",
          platform: "meta",
          hookText: "Stop chasing unpaid invoices",
          url: "https://facebook.com/ads/library/?id=123",
        },
      },
      res: okExt,
      pathname: "/api/v1/marketing/extension/save",
      url: new URL("http://127.0.0.1:4152/api/v1/marketing/extension/save"),
      requestOrigin: "http://127.0.0.1:4152",
    });
    const okExtOut = await okExt.result();
    assert.equal(okExtOut.status, 201);
    assert.equal(JSON.parse(okExtOut.body.toString()).swipe.brand, "Jobber");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
