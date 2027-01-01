import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import vm from "node:vm";
import { createStore } from "../marketing/store.mjs";
import { person } from "./helpers.mjs";
import { startMarketing } from "./marketingWorld.mjs";

/* Hubs, the sample data of the demo, making ads, and what people outside reach. */

let w;
beforeEach(async () => {
  w = await startMarketing();
});
afterEach(() => w.close());

const MP4 = { "Content-Type": "video/mp4" };
const addCreative = async (id, more = {}) =>
  (await w.ok("POST", `/${id}/creatives`, { title: "First", ...more }))
    .creative;
const upload = (path, raw, { as, headers = MP4 } = {}) =>
  w.hq.call("POST", `/marketing${path}`, { as, raw, headers });
const open = (path, init) => fetch(new URL(path, w.hq.base), init);

test("a company starts with no hub, and a new one is empty", async () => {
  assert.deepEqual((await w.ok("GET", "")).hubs, []);
  const hub = await w.newHub({ domain: "https://www.shop.test/en/" });
  assert.equal(hub.domain, "www.shop.test");
  assert.equal(hub.sample, false);
  for (const part of ["accounts", "campaigns", "creatives", "partners"])
    assert.deepEqual(hub[part], [], part);
  const { total, before } = await w.numbers(hub.id);
  assert.equal(total.spend, 0);
  assert.equal(total.roas, null);
  assert.equal(before, null);
  await w.refused(400, "POST", "", { name: " " });
});

test("the demo gets a sample hub that says so and can be emptied", async () => {
  for (const id of ["sarah", "priya", "elena", "devon"])
    await w.hq.db.upsertUser(person(id));
  const [summary, ...more] = (await w.ok("GET", "")).hubs;
  assert.equal(more.length, 0);
  assert.equal(summary.sample, true);
  const id = summary.id;
  const numbers = await w.numbers(id, 7);
  assert.equal(numbers.countedFrom, "sample");
  assert.ok(numbers.total.spend > 1000 && numbers.total.spend < 10_000);
  assert.equal(numbers.days.length, 7);
  const sample = await w.hub(id);
  assert.match(
    await w.refused(
      400,
      "POST",
      `/${id}/partners/${sample.partners[0].id}/payout`,
    ),
    /samples/,
  );

  const mine = await addCreative(id);
  await w.ok("POST", `/${id}/creatives/${sample.creatives[0].id}/iterate`, {});
  await w.refused(403, "POST", `/${id}/start`, {}, "ben");
  const { hub } = await w.ok("POST", `/${id}/start`);
  assert.equal(hub.sample, false);
  assert.deepEqual(
    hub.creatives.map((c) => c.id),
    [mine.id],
  );
  assert.deepEqual(
    [hub.accounts, hub.campaigns, hub.swipes, hub.objections, hub.partners],
    [[], [], [], [], []],
  );
  assert.equal((await w.numbers(id)).total.spend, 0);
});

test("linking an account throws the samples out", async () => {
  for (const id of ["sarah", "priya", "elena", "devon"])
    await w.hq.db.upsertUser(person(id));
  const [{ id }] = (await w.ok("GET", "")).hubs;
  const { hub } = await w.withMeta(id);
  assert.equal(hub.sample, false);
  assert.deepEqual(
    hub.accounts.map((a) => a.accountId),
    ["act_1"],
  );
  assert.deepEqual(hub.campaigns, []);
});

test("everyone works on ads, and only who manages a hub changes it", async () => {
  const { id } = await w.newHub();
  const { hub } = await w.ok("GET", `/${id}`, undefined, "ben");
  assert.deepEqual(hub.can, { manage: false, connect: false });
  await w.ok("POST", `/${id}/creatives`, { title: "By Ben" }, "ben");
  for (const [method, path, body] of [
    ["PATCH", "", { name: "Mine" }],
    ["DELETE", "", undefined],
    ["POST", "/partners", { name: "Ben" }],
    ["POST", "/rules", { name: "R", metric: "roas_below", threshold: 1 }],
    ["DELETE", "/rules/rl-1", undefined],
    ["PUT", "/stripe", { connectionId: null }],
  ])
    await w.refused(403, method, `/${id}${path}`, body, "ben");

  const own = await w.newHub({ name: "Ben's" }, "ben");
  assert.deepEqual(own.can, { manage: true, connect: false });
  await w.ok("PATCH", `/${own.id}`, { targetRoas: 4 }, "ben");
  await w.refused(403, "PUT", `/${own.id}/stripe`, {}, "ben");

  const hidden = await w.newHub({ visibility: "private" });
  await w.refused(404, "GET", `/${hidden.id}`, undefined, "ben");
  await w.refused(404, "GET", `/${hidden.id}/numbers`, undefined, "ben");
  await w.ok("DELETE", `/${hidden.id}`);
  await w.refused(404, "GET", `/${hidden.id}`);
});

test("two people who change a hub at the same time both keep their change", async () => {
  const { id } = await w.newHub();
  await Promise.all([
    addCreative(id, { title: "A" }),
    addCreative(id, { title: "B" }),
    w.ok("POST", `/${id}/objections`, { quote: "Too dear" }),
    w.ok("PATCH", `/${id}`, { targetRoas: 5 }),
  ]);
  const hub = await w.hub(id);
  assert.deepEqual(hub.creatives.map((c) => c.title).sort(), ["A", "B"]);
  assert.equal(new Set(hub.creatives.map((c) => c.code)).size, 2);
  assert.equal(hub.objections.length, 1);
  assert.equal(hub.targetRoas, 5);
});

test("numbers and links of an ad cannot be sent along", async () => {
  const { id } = await w.newHub();
  const ad = await addCreative(id, {
    metrics: { roas: 99 },
    shareToken: "mine",
    hooks: [{ id: "h", line: "Look" }],
  });
  assert.equal(ad.metrics.roas, 0);
  assert.match(ad.shareToken, /^cr_[\w-]{32}$/);
  const path = `/${id}/creatives/${ad.id}`;
  await w.ok("PATCH", path, { stage: "nonsense", title: "New", id: "x" });
  const { creative: next } = await w.ok("POST", `${path}/iterate`, {
    mode: "body_remix",
  });
  assert.equal(next.parentId, ad.id);
  assert.notEqual(next.shareToken, ad.shareToken);
  assert.deepEqual(next.hooks, ad.hooks);
  const { comment } = await w.ok("POST", `${path}/comments`, {
    text: "Shorter",
    sec: 3,
    author: "Somebody else",
  });
  assert.equal(comment.author, "ana");
  await w.ok("POST", `/${id}/creatives/bulk`, {
    ids: [ad.id],
    action: "approve",
  });
  const now = (await w.hub(id)).creatives.find((c) => c.id === ad.id);
  assert.deepEqual([now.title, now.stage], ["New", "produce"]);
});

test("footage is kept with HQ's files, played in parts and deleted with its ad", async () => {
  const { id } = await w.newHub();
  const ad = await addCreative(id);
  const path = `/${id}/creatives/${ad.id}`;
  const { status, body } = await upload(
    `${path}/media?name=take%201.mp4&role=hook`,
    "0123456789",
    { as: "ana" },
  );
  assert.equal(status, 200);
  const { asset } = body;
  assert.deepEqual(
    [asset.filename, asset.kind, asset.role, asset.sizeBytes],
    ["take 1.mp4", "video", "hook", 10],
  );
  const whole = await open(asset.url);
  assert.equal(whole.headers.get("content-type"), "video/mp4");
  assert.equal(await whole.text(), "0123456789");
  const range = async (Range) => {
    const res = await open(asset.url, { headers: { Range } });
    return [res.status, res.headers.get("content-range"), await res.text()];
  };
  assert.deepEqual(await range("bytes=2-4"), [206, "bytes 2-4/10", "234"]);
  assert.deepEqual(await range("bytes=7-"), [206, "bytes 7-9/10", "789"]);
  assert.deepEqual(await range("bytes=-3"), [206, "bytes 7-9/10", "789"]);
  assert.equal((await range("bytes=50-"))[0], 416);

  const drawing = await upload(`${path}/media?name=a.svg`, "<svg/>", {
    as: "ana",
    headers: { "Content-Type": "image/svg+xml" },
  });
  assert.equal(drawing.status, 415);

  // Nothing else that HQ keeps comes out of this address, and its list does not show these.
  const other = await w.hq.server.products.blobs?.putBlob?.({});
  assert.equal(other, undefined);
  const { body: blobs } = await w.hq.call("GET", "/blobs", { as: "ben" });
  assert.ok(!JSON.stringify(blobs).includes(asset.id));

  await w.ok("DELETE", path);
  assert.equal((await open(asset.url)).status, 404);
});

test("a creator sends footage with the link, and gets no further", async () => {
  const { id } = await w.newHub();
  const ad = await addCreative(id, {
    title: "</script><script>alert(1)</script>",
    stage: "produce",
  });
  const link = `/public/creative/${ad.shareToken}`;
  const page = await open(`/api/v1/marketing${link}`);
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  assert.doesNotMatch(await page.text(), /<script>alert/);
  const { status } = await upload(`${link}/upload?name=a.mp4&role=cut`, "film");
  assert.equal(status, 201);
  const [now] = (await w.hub(id)).creatives;
  assert.equal(now.stage, "edit");
  assert.equal(now.assets.length, 1);
  for (const token of ["cr_0123456789abcd", "%25%25%25%25%25%25%25%25", id])
    assert.equal(
      (await open(`/api/v1/marketing/public/creative/${token}`)).status === 200,
      false,
    );
});

test("links that could be worked out are replaced, and made-up events deleted", async () => {
  const { id } = await w.newHub();
  const ad = await addCreative(id);
  const old = { shareToken: "cr_0123456789abcd" };
  await w.hq.db.exec(
    "UPDATE hq_marketing_hubs SET creatives_json = ? WHERE id = ?",
    [JSON.stringify([{ ...ad, ...old }]), id],
  );
  const event = (key, session, payload) =>
    w.hq.db.exec(
      "INSERT INTO hq_marketing_events (id, hub_id, event_type, session_id, payload_json, created_at) VALUES (?, ?, 'purchase', ?, ?, ?)",
      [key, id, session, payload, new Date().toISOString()],
    );
  await event("e1", "sim_ab12", "{}");
  await event("e2", "", '{"stripeEventId":"evt_1"}');
  await event("e3", "s_1", "{}");
  await createStore(w.hq.db).ensureSchema();
  const [now] = (await w.hub(id)).creatives;
  assert.match(now.shareToken, /^cr_[\w-]{32}$/);
  assert.equal(now.title, ad.title);
  const left = await w.hq.db.queryAll(
    "SELECT id FROM hq_marketing_events WHERE hub_id = ?",
    [id],
  );
  assert.deepEqual(
    left.map((e) => e.id),
    ["e3"],
  );
});

test("the website's tag counts coming by a link, and the last link only", async () => {
  const { id } = await w.newHub();
  const res = await open(`/api/v1/marketing/pixel.js?hub=${id}`);
  const code = await res.text();
  const kept = new Map();
  const visit = (href) => {
    const sent = [];
    const location = new URL(href);
    vm.runInNewContext(code, {
      URLSearchParams,
      location,
      window: {},
      crypto,
      localStorage: {
        getItem: (k) => kept.get(k) ?? null,
        setItem: (k, v) => kept.set(k, v),
      },
      navigator: {
        sendBeacon: (_to, text) => Boolean(sent.push(JSON.parse(text))),
      },
    });
    return sent[0];
  };
  const first = visit("https://shop.test/?utm_source=facebook&fbclid=f1");
  assert.deepEqual(
    [first.eventType, first.clickSource, first.clickId],
    ["click", "meta", "f1"],
  );
  const next = visit("https://shop.test/prices");
  assert.deepEqual([next.eventType, next.clickId], ["pageview", "f1"]);
  assert.equal(next.sessionId, first.sessionId);
  const partner = visit("https://shop.test/?ref=Jake");
  assert.deepEqual(
    [partner.eventType, partner.refCode, partner.clickId, partner.utmSource],
    ["click", "Jake", "", ""],
  );
  assert.equal(
    (await open("/api/v1/marketing/pixel.js?hub=mkt-none")).status,
    404,
  );
});

test("a partner's page shows their own earnings", async () => {
  const { id } = await w.newHub();
  const { partner } = await w.ok("POST", `/${id}/partners`, {
    name: "<b>Jake</b>",
    code: "J-K",
  });
  assert.equal(partner.code, "jk");
  await w.refused(409, "POST", `/${id}/partners`, { name: "JK" });
  const page = await open(
    `/api/v1/marketing/public/partner/${partner.portalToken}`,
  );
  const html = await page.text();
  assert.match(html, /\?ref=jk/);
  assert.match(html, /\$0\.00/);
  assert.doesNotMatch(html, /<b>Jake/);
});

test("the browser extension saves an ad with the token of a hub", async () => {
  const { id, commissionConfig } = await w.newHub();
  const save = (token) =>
    w.hq.call("POST", "/marketing/extension/save", {
      body: { brand: "Rival", platform: "x", url: "javascript:alert(1)" },
      headers: { "X-Bolster-Extension-Token": token },
    });
  assert.equal((await save("ext_0123456789")).status, 401);
  assert.equal((await save(commissionConfig.extensionToken)).status, 201);
  const [swipe] = (await w.hub(id)).swipes;
  assert.deepEqual(
    [swipe.brand, swipe.platform, swipe.url],
    ["Rival", "x", ""],
  );
  // Nobody said how long it has been running.
  assert.equal(swipe.daysActive, null);
  const { creative } = await w.ok("POST", `/${id}/swipes/${swipe.id}/brief`);
  assert.equal(creative.title, "Answer to Rival");
});

test("an ad's address cannot make HQ read its own network", async () => {
  const { id } = await w.newHub();
  const { swipe } = await w.ok("POST", `/${id}/swipes/from-url`, {
    url: `${w.hq.base}/health`,
  });
  assert.equal(swipe.hookText, "");
  await w.refused(400, "POST", `/${id}/swipes/from-url`, {
    url: "file:///etc",
  });
});

test("hooks are written by the connected model, or not at all", async () => {
  const { id } = await w.newHub();
  const ad = await addCreative(id, { angle: "Quotes in a minute" });
  const path = `/${id}/creatives/${ad.id}/hooks`;
  const keys = [
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
  ];
  const real = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  try {
    assert.match(await w.refused(409, "POST", path), /No AI account/);
    await w.connect("anthropic", { secret: "sk-ant-test" });
    w.outside.instead["https://api.anthropic.com/v1/messages"] = () =>
      new Response(
        `data: ${JSON.stringify({
          type: "content_block_delta",
          delta: {
            type: "text_delta",
            text: "<hook><label>Ask</label><line>Still at the desk?</line><visual>Night</visual><overlay>9 PM</overlay></hook>",
          },
        })}\n\n`,
      );
    const { hooks, hub } = await w.ok("POST", path);
    assert.equal(hooks[0].line, "Still at the desk?");
    assert.equal(hub.creatives[0].hooks.length, 1);
  } finally {
    for (const k of keys) if (real[k] !== undefined) process.env[k] = real[k];
  }
});

test("agents see and do what the person they work for may", async () => {
  const { id } = await w.newHub({ visibility: "private" });
  const tool = (name) =>
    w.hq.server.marketing.agentTools.find((t) => t.name === name);
  const run = (name, args, userId) => tool(name).run(args, { userId });
  assert.deepEqual(await run("marketing_list_hubs", {}, "ben"), { hubs: [] });
  assert.deepEqual(await run("marketing_list_hubs", {}, undefined), {
    hubs: [],
  });
  for (const { name } of w.hq.server.marketing.agentTools.slice(1))
    assert.deepEqual(
      await run(name, { hubId: id, title: "x", url: "https://x.test" }, "ben"),
      { error: "Marketing hub not found" },
    );
  const made = await run(
    "marketing_create_creative",
    { title: "Agent's" },
    "ana",
  );
  assert.equal(made.ok, true);
  const seen = await run("marketing_get_performance", { days: 7 }, "ana");
  assert.equal(seen.ads[0].title, "Agent's");
  const open_ = await w.newHub({ name: "Open" });
  assert.match(
    (await run("marketing_evaluate_rules", { hubId: open_.id }, "ben")).error,
    /owner of this hub or an admin/,
  );
});
