import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  day,
  GOOGLE_KEY,
  metaCampaign,
  metaDay,
  startMarketing,
} from "./marketingWorld.mjs";

/* Ad accounts that a hub reads from Meta and Google, and changing their campaigns. */

let w;
beforeEach(async () => {
  w = await startMarketing();
});
afterEach(() => w.close());

const sent = (part) =>
  w.outside.asked.filter((c) => c.method === "POST" && c.path.includes(part));

test("a hub shows what its Meta campaigns really cost and brought in", async () => {
  w.outside.meta.campaigns = [metaCampaign("11", "Kitchens")];
  w.outside.meta.days = [
    metaDay("11", 0, { spend: 40, value: 120, orders: 2 }),
    metaDay("11", 3, { spend: 60, value: 80, orders: 1 }),
    // In the seven days before the last seven.
    metaDay("11", 9, { spend: 50, value: 25, orders: 1 }),
  ];
  const { id } = await w.newHub();
  const { hub } = await w.withMeta(id);
  assert.deepEqual(
    hub.campaigns.map(
      ({ name, platform, objective, status, dailyBudgetUsd }) => [
        name,
        platform,
        objective,
        status,
        dailyBudgetUsd,
      ],
    ),
    [["Kitchens", "meta", "Sales", "active", 100]],
  );
  const { total, before, campaigns, days, countedFrom } = await w.numbers(
    id,
    7,
  );
  assert.equal(countedFrom, null);
  assert.equal(total.spend, 100);
  assert.equal(total.value, 200);
  assert.equal(total.conversions, 3);
  assert.equal(total.networkRoas, 2);
  // HQ has counted no sale of its own, and does not say that it was zero times the cost.
  assert.equal(total.revenue, 0);
  assert.equal(before.spend, 50);
  assert.equal(campaigns[hub.campaigns[0].id].spend, 100);
  assert.equal(days.length, 7);
  assert.deepEqual(
    days.filter((d) => d.spend).map((d) => [d.day, d.spend]),
    [
      [day(3), 60],
      [day(0), 40],
    ],
  );
  // Reading again replaces the days and does not add them up.
  await w.ok("POST", `/${id}/sync`);
  assert.equal((await w.numbers(id, 7)).total.spend, 100);
});

test("the key stays in the vault, and only an admin links an account", async () => {
  const { id } = await w.newHub({}, "ben");
  const connectionId = await w.connect("meta-ads", { secret: "meta-token" });
  const body = { connectionId, accountId: "act_1" };
  await w.refused(403, "POST", `/${id}/accounts`, body, "ben");
  await w.refused(
    403,
    "GET",
    `/${id}/accounts/available?connection=${connectionId}`,
    undefined,
    "ben",
  );
  const { accounts } = await w.ok(
    "GET",
    `/${id}/accounts/available?connection=${connectionId}`,
  );
  // From both pages of Meta's answer.
  assert.deepEqual(
    accounts.map((a) => a.accountId),
    ["act_1", "act_2"],
  );
  const { hub } = await w.ok("POST", `/${id}/accounts`, body);
  assert.doesNotMatch(JSON.stringify(hub), /meta-token/);
  assert.ok(
    w.outside.asked.every(
      (c) => c.headers.get("authorization") === "Bearer meta-token",
    ),
  );
});

test("accounts of two currencies are not added up", async () => {
  const { id } = await w.newHub();
  const { connectionId } = await w.withMeta(id);
  const error = await w.refused(400, "POST", `/${id}/accounts`, {
    connectionId,
    accountId: "act_2",
  });
  assert.match(error, /counts in USD, and that account in EUR/);
  const other = await w.newHub({ name: "Europe" });
  const { hub } = await w.ok("POST", `/${other.id}/accounts`, {
    connectionId,
    accountId: "act_2",
  });
  assert.equal(hub.currency, "EUR");
});

test("pausing a campaign and changing its budget happens at Meta", async () => {
  w.outside.meta.campaigns = [
    metaCampaign("11", "Kitchens"),
    metaCampaign("12", "By ad set", { daily_budget: undefined }),
  ];
  const { id } = await w.newHub();
  const { hub } = await w.withMeta(id);
  const [kitchens, byAdSet] = hub.campaigns;
  const path = `/${id}/campaigns/${kitchens.id}`;

  await w.refused(403, "PATCH", path, { status: "paused" }, "ben");
  assert.equal(sent("/11").length, 0);

  const after = await w.ok("PATCH", path, { status: "paused" });
  assert.deepEqual(JSON.parse(sent("/11")[0].body), { status: "PAUSED" });
  assert.equal(after.hub.campaigns[0].status, "paused");

  await w.ok("PATCH", path, { dailyBudgetUsd: 125.5 });
  assert.deepEqual(JSON.parse(sent("/11")[1].body), { daily_budget: 12550 });

  const error = await w.refused(
    400,
    "PATCH",
    `/${id}/campaigns/${byAdSet.id}`,
    { dailyBudgetUsd: 50 },
  );
  assert.match(error, /no daily budget of its own/);

  // What Meta refuses is not shown as done.
  w.outside.instead["https://graph.facebook.com/v27.0/11"] = () =>
    Response.json(
      { error: { message: "Needs ads_management" } },
      { status: 403 },
    );
  assert.match(
    await w.refused(400, "PATCH", path, { status: "active" }),
    /Needs ads_management/,
  );
  assert.equal((await w.hub(id)).campaigns[0].status, "paused");

  const { failed } = await w.ok("POST", `/${id}/campaigns/bulk`, {
    ids: [kitchens.id, byAdSet.id],
    op: "enable",
  });
  assert.deepEqual(
    failed.map((f) => f.name),
    ["Kitchens"],
  );
});

test("an account that stops to answer says so, and its numbers stay", async () => {
  w.outside.meta.campaigns = [metaCampaign("11", "Kitchens")];
  w.outside.meta.days = [metaDay("11", 1, { spend: 40 })];
  const { id } = await w.newHub();
  const { connectionId } = await w.withMeta(id);
  w.outside.instead["https://graph.facebook.com"] = () =>
    Response.json(
      { error: { code: 190, message: "The token has ended" } },
      { status: 400 },
    );
  const { hub } = await w.ok("POST", `/${id}/sync`);
  assert.match(hub.accounts[0].syncError, /The token has ended/);
  assert.equal((await w.numbers(id)).total.spend, 40);
  // Apps asks for another token then.
  assert.equal(w.hq.server.workflows.connections.isRefused(connectionId), true);

  w.outside.instead = {};
  const again = await w.ok("POST", `/${id}/sync`);
  assert.equal(again.hub.accounts[0].syncError, null);
  assert.equal(
    w.hq.server.workflows.connections.isRefused(connectionId),
    false,
  );
});

test("a planned campaign becomes the real one, and a deleted one keeps its cost", async () => {
  const { id } = await w.newHub();
  const { creative } = await w.ok("POST", `/${id}/creatives`, {
    title: "Kitchen in a minute",
    hooks: [{ id: "h", label: "A", line: "Look" }],
    creator: "Jake",
    ratios: ["9:16"],
    platforms: ["meta"],
    landingUrl: "https://shop.test/demo?a=1",
  });
  const { planned } = await w.ok(
    "POST",
    `/${id}/creatives/${creative.id}/plan`,
    {
      dailyBudgetUsd: 50,
    },
  );
  const [ad] = planned[0].adSets[0].ads;
  assert.match(ad.name, /^\d{6}_AD101_H1_Jake_9x16$/);
  assert.equal(
    ad.utmUrl,
    `https://shop.test/demo?a=1&utm_source=meta&utm_medium=paid&utm_campaign=meta-ad-101&utm_content=${ad.name.toLowerCase()}`,
  );
  // Planning starts nothing.
  assert.equal(planned[0].status, "planned");
  assert.equal(w.outside.asked.length, 0);
  await w.refused(400, "PATCH", `/${id}/campaigns/${planned[0].id}`, {
    status: "active",
  });

  w.outside.meta.campaigns = [metaCampaign("11", planned[0].name)];
  w.outside.meta.days = [
    metaDay("11", 1, { spend: 20 }),
    metaDay("99", 2, { spend: 5 }),
  ];
  w.outside.meta.ads = [
    {
      campaign_id: "11",
      adset_id: "5",
      adset_name: "Homeowners",
      ad_id: "7",
      ad_name: ad.name,
      spend: "20",
      impressions: "1000",
      clicks: "30",
      frequency: "1.5",
      actions: [
        { action_type: "video_view", value: "400" },
        { action_type: "omni_purchase", value: "2" },
      ],
      action_values: [{ action_type: "omni_purchase", value: "60" }],
      video_p50_watched_actions: [{ action_type: "video_view", value: "100" }],
    },
  ];
  const { hub } = await w.withMeta(id);
  const real = hub.campaigns.find((c) => c.id === planned[0].id);
  assert.equal(real.status, "active");
  assert.deepEqual(real.creativeIds, [creative.id]);
  assert.equal(real.adSets[0].name, "Homeowners");
  const ended = hub.campaigns.find((c) => c.externalId === "99");
  assert.equal(ended.status, "ended");
  assert.equal((await w.numbers(id)).total.spend, 25);

  const [cut] = hub.creatives;
  assert.equal(cut.stage, "live");
  assert.deepEqual(cut.metrics, {
    spendUsd: 20,
    revenueUsd: 60,
    roas: 3,
    cpaUsd: 10,
    ctr: 3,
    hookRate: 40,
    holdRate: 25,
    frequency: 1.5,
    conversions: 2,
  });
});

test("Google Ads takes a pass that HQ gets for the key", async () => {
  w.outside.google.campaigns = [
    {
      campaign: {
        id: "31",
        name: "Brand",
        status: "ENABLED",
        advertisingChannelType: "SEARCH",
      },
      campaignBudget: {
        resourceName: "customers/200/campaignBudgets/8",
        amountMicros: "50000000",
      },
    },
    {
      campaign: {
        id: "32",
        name: "Film",
        status: "PAUSED",
        advertisingChannelType: "VIDEO",
      },
      campaignBudget: { amountMicros: "1", explicitlyShared: true },
    },
  ];
  w.outside.google.days = [
    {
      campaign: { id: "31", name: "Brand", advertisingChannelType: "SEARCH" },
      segments: { date: day(1) },
      metrics: {
        costMicros: "12500000",
        impressions: "100",
        clicks: "9",
        conversions: 1.5,
        conversionsValue: 90,
      },
    },
  ];
  const { id } = await w.newHub();
  const connectionId = await w.connect("google-ads", { secret: GOOGLE_KEY });
  const { hub } = await w.ok("POST", `/${id}/accounts`, {
    connectionId,
    accountId: "200",
  });
  assert.deepEqual(
    hub.campaigns.map((c) => [c.name, c.platform, c.status, c.dailyBudgetUsd]),
    [
      ["Brand", "google", "active", 50],
      ["Film", "youtube", "paused", 0.000001],
    ],
  );
  const { total, platforms } = await w.numbers(id);
  assert.equal(total.spend, 12.5);
  assert.equal(platforms.google.value, 90);

  const asked = w.outside.asked;
  const passes = asked.filter(
    (c) => c.url.hostname === "oauth2.googleapis.com",
  );
  // One is enough for an hour, and it is asked for only there.
  assert.equal(passes.length, 1);
  assert.ok(!asked.some((c) => c.url.hostname === "somewhere.example"));
  const ads = asked.filter(
    (c) => c.url.hostname === "googleads.googleapis.com",
  );
  assert.ok(
    ads.every(
      (c) => c.headers.get("authorization") === "Bearer pass-for-an-hour",
    ),
  );
  assert.equal(ads.at(-1).headers.get("login-customer-id"), "100");
  assert.ok(!asked.some((c) => /PRIVATE KEY/.test(c.body)));

  const [brand, film] = hub.campaigns;
  await w.ok("PATCH", `/${id}/campaigns/${brand.id}`, { dailyBudgetUsd: 60.5 });
  assert.deepEqual(
    JSON.parse(sent("campaignBudgets:mutate")[0].body).operations[0],
    {
      updateMask: "amount_micros",
      update: {
        resourceName: "customers/200/campaignBudgets/8",
        amountMicros: "60500000",
      },
    },
  );
  await w.ok("PATCH", `/${id}/campaigns/${film.id}`, { status: "active" });
  assert.equal(
    JSON.parse(sent("campaigns:mutate")[0].body).operations[0].update.status,
    "ENABLED",
  );
  assert.match(
    await w.refused(400, "PATCH", `/${id}/campaigns/${film.id}`, {
      dailyBudgetUsd: 9,
    }),
    /shares its budget/,
  );
});

test("a key that is not one, or that its tool refuses, is not saved", async () => {
  const tryOut = async (app, secret) => {
    const { status, body } = await w.hq.call(
      "POST",
      `/apps/${app}/connections`,
      {
        as: "ana",
        body: { secret },
      },
    );
    assert.equal(status, 400);
    return body.error;
  };
  assert.match(await tryOut("google-ads", "{}"), /not a service account key/);
  assert.match(await tryOut("stripe", "pk_live_1"), /publishable key/);
  w.outside.instead["https://oauth2.googleapis.com"] = () =>
    Response.json({ error: "invalid_grant" }, { status: 400 });
  assert.match(await tryOut("google-ads", GOOGLE_KEY), /did not accept/);
  w.outside.instead["https://graph.facebook.com"] = () =>
    Response.json({ error: { code: 190, message: "No" } }, { status: 400 });
  assert.match(await tryOut("meta-ads", "x"), /did not accept/);
  assert.equal(
    (await w.hq.db.queryAll("SELECT id FROM wf_connections")).length,
    0,
  );
});

test("a service account that nobody invited says what is missing", async () => {
  w.outside.instead["https://googleads.googleapis.com"] = () =>
    Response.json(
      {
        error: {
          message: "Unauthenticated",
          details: [
            {
              errors: [
                {
                  errorCode: { authenticationError: "NOT_ADS_USER" },
                  message: "Not associated with any Ads accounts.",
                },
              ],
            },
          ],
        },
      },
      { status: 401 },
    );
  const { id } = await w.newHub();
  const connectionId = await w.connect("google-ads", { secret: GOOGLE_KEY });
  assert.match(
    await w.refused(
      400,
      "GET",
      `/${id}/accounts/available?connection=${connectionId}`,
    ),
    /Not associated with any Ads accounts/,
  );
  // Its key is right, so nobody is asked for another one.
  const { connections } = w.hq.server.workflows;
  assert.equal(connections.isRefused(connectionId), false);
});

test("unlinking takes the numbers away and changes nothing at Meta", async () => {
  w.outside.meta.campaigns = [metaCampaign("11", "Kitchens")];
  w.outside.meta.days = [metaDay("11", 1, { spend: 40 })];
  const { id } = await w.newHub();
  const { hub } = await w.withMeta(id);
  const after = await w.ok("DELETE", `/${id}/accounts/${hub.accounts[0].id}`);
  assert.deepEqual([after.hub.accounts, after.hub.campaigns], [[], []]);
  assert.equal((await w.numbers(id)).total.spend, 0);
  assert.equal(sent("").length, 0);
});

test("a rule asks before it raises a budget, and then does exactly that", async () => {
  w.outside.meta.campaigns = [metaCampaign("11", "Kitchens")];
  w.outside.meta.days = [metaDay("11", 1, { spend: 2000, value: 1 })];
  const { id } = await w.newHub();
  await w.withMeta(id);
  const stripe = await w.withStripe(id);
  const sale = (n) =>
    w.stripeSends(stripe, "checkout.session.completed", {
      id: `cs_${n}`,
      mode: "payment",
      payment_status: "paid",
      amount_total: 500_000,
      currency: "usd",
      metadata: { utm_source: "facebook", utm_campaign: "11" },
    });
  await sale(1);
  await w.ok("POST", `/${id}/rules/run`);
  assert.equal((await w.needsYou()).length, 0, "2.5 times is not enough");

  await sale(2);
  await w.refused(403, "POST", `/${id}/rules/run`, {}, "ben");
  // Two at the same time ask once.
  await Promise.all([
    w.ok("POST", `/${id}/rules/run`),
    w.ok("POST", `/${id}/rules/run`),
  ]);
  const [item, ...more] = await w.needsYou();
  assert.equal(more.length, 0);
  assert.equal(item.financial, true);
  assert.match(item.title, /Kitchens from \$100\.00 to \$120\.00/);
  assert.match(
    item.meta,
    /cost \$2,000\.00 and brought in \$10,000\.00 \(5x\)/,
  );
  assert.equal(sent("/11").length, 0);

  assert.equal((await w.decide(item.id, "approve", "ben")).status, 403);
  const { body } = await w.decide(item.id);
  assert.match(body.execution.done, /\$120\.00/);
  assert.deepEqual(JSON.parse(sent("/11")[0].body), { daily_budget: 12000 });
  const [campaign] = (await w.hub(id)).campaigns;
  assert.equal(campaign.dailyBudgetUsd, 120);
  assert.equal(campaign.pendingChange, null);

  // It does not ask again the next hour.
  await w.ok("POST", `/${id}/rules/run`);
  assert.equal((await w.needsYou()).length, 0);
});

test("a budget that changed meanwhile, or that Meta refuses, is told and not done", async () => {
  w.outside.meta.campaigns = [
    metaCampaign("11", "Kitchens"),
    metaCampaign("12", "Baths"),
  ];
  w.outside.meta.days = [
    metaDay("11", 1, { spend: 2000 }),
    metaDay("12", 1, { spend: 2000 }),
  ];
  const { id } = await w.newHub();
  const { hub } = await w.withMeta(id);
  const stripe = await w.withStripe(id);
  for (const utm_campaign of ["Kitchens", "baths"])
    await w.stripeSends(stripe, "checkout.session.completed", {
      id: `cs_${utm_campaign}`,
      mode: "payment",
      payment_status: "paid",
      amount_total: 1_000_000,
      currency: "usd",
      metadata: { utm_campaign },
    });
  await w.ok("POST", `/${id}/rules/run`);
  const items = await w.needsYou();
  const about = (name) => items.find((i) => i.title.includes(name)).id;
  const kitchens = hub.campaigns.find((c) => c.name === "Kitchens");
  await w.ok("PATCH", `/${id}/campaigns/${kitchens.id}`, {
    dailyBudgetUsd: 300,
  });
  const first = await w.decide(about("Kitchens"));
  assert.match(first.body.execution.error, /changed since this was asked/);
  assert.equal(sent("/11").length, 1);

  w.outside.instead["https://graph.facebook.com/v27.0/12"] = () =>
    Response.json({ error: { message: "Too low" } }, { status: 400 });
  const second = await w.decide(about("Baths"));
  assert.match(second.body.execution.error, /Too low/);
  const baths = (await w.hub(id)).campaigns.find((c) => c.name === "Baths");
  assert.match(baths.changeError, /Too low/);
  assert.equal(baths.dailyBudgetUsd, 100);
});

test("the numbers are read by themselves, by one server at a time", async () => {
  const { id } = await w.newHub();
  await w.withMeta(id);
  w.outside.meta.campaigns = [metaCampaign("11", "Kitchens")];
  w.outside.meta.days = [metaDay("11", 1, { spend: 7 })];
  w.outside.asked.length = 0;
  const { scheduler } = w.hq.server.marketing;
  await scheduler.tick();
  assert.equal((await w.numbers(id)).total.spend, 7);
  const asked = w.outside.asked.length;
  await scheduler.tick();
  assert.equal(w.outside.asked.length, asked);
});
