import assert from "node:assert/strict";
import crypto from "node:crypto";
import { addDays, today } from "../marketing/days.mjs";
import { startServer } from "./helpers.mjs";

const { privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
/** A key file as Google Cloud gives it, with a key that opens nothing. */
export const GOOGLE_KEY = JSON.stringify({
  type: "service_account",
  client_email: "hq@example.iam.gserviceaccount.com",
  private_key: privateKey,
  token_uri: "https://somewhere.example/token",
});
const SIGNING_SECRET = "whsec_test";
export const day = (ago) => addDays(today("UTC"), -ago);

/**
 * HQ with Meta, Google Ads and Stripe as they answer, in place of the real ones. What they
 * have can be changed by a test, and `asked` is what HQ sent them.
 */
export async function startMarketing() {
  const realFetch = globalThis.fetch;
  const outside = {
    asked: [],
    meta: {
      accounts: [
        { id: "act_1", name: "Shop", currency: "USD", timezone_name: "UTC" },
        { id: "act_2", name: "Shop EU", currency: "EUR", timezone_name: "UTC" },
      ],
      campaigns: [],
      days: [],
      ads: [],
    },
    google: { campaigns: [], days: [] },
    /** What to answer instead, by the start of the address. */
    instead: {},
  };
  const answers = {
    "graph.facebook.com": ({ path, url, method }) => {
      const { meta } = outside;
      if (method === "POST") return { success: true };
      if (path.endsWith("/me/adaccounts")) {
        // In two pages, as a company with many gets them.
        const after = url.searchParams.get("after");
        const [first, ...rest] = meta.accounts;
        return after
          ? { data: rest }
          : {
              data: [first],
              paging: { cursors: { after: "2" }, next: "https://next" },
            };
      }
      if (path.endsWith("/me")) return { id: "9" };
      if (path.endsWith("/campaigns")) return { data: meta.campaigns };
      const range = JSON.parse(url.searchParams.get("time_range"));
      return {
        data:
          url.searchParams.get("level") === "ad"
            ? meta.ads
            : meta.days.filter(
                (d) =>
                  d.date_start >= range.since && d.date_start <= range.until,
              ),
      };
    },
    "oauth2.googleapis.com": () => ({
      access_token: "pass-for-an-hour",
      expires_in: 3600,
    }),
    "googleads.googleapis.com": ({ path, body }) => {
      if (path.endsWith(":listAccessibleCustomers"))
        return { resourceNames: ["customers/100"] };
      if (path.endsWith(":mutate")) return { results: [{}] };
      const { query } = JSON.parse(body);
      if (query.includes("customer_client"))
        return {
          results: [
            {
              customerClient: {
                id: "200",
                descriptiveName: "Search",
                currencyCode: "USD",
                timeZone: "UTC",
              },
            },
          ],
        };
      return {
        results: query.includes("segments.date")
          ? outside.google.days
          : outside.google.campaigns,
      };
    },
    "api.stripe.com": ({ path }) =>
      path.endsWith("/transfers") ? { id: "tr_1" } : { object: "balance" },
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "127.0.0.1") return realFetch(input, init);
    const call = {
      url,
      path: url.pathname,
      method: init.method ?? "GET",
      headers: new Headers(init.headers),
      body: init.body ? String(init.body) : "",
    };
    outside.asked.push(call);
    const other = Object.entries(outside.instead).find(([start]) =>
      url.href.startsWith(start),
    )?.[1];
    if (other) return other(call);
    return Response.json(answers[url.hostname]?.(call) ?? {});
  };

  const hq = await startServer();
  // Postgres keeps its rows between tests, unlike a fresh SQLite file.
  for (const table of [
    "vault_secrets",
    "wf_connections",
    "needs_you_items",
    "hq_marketing_hubs",
    "hq_marketing_events",
    "hq_marketing_days",
    "hq_marketing_payments",
    "hq_marketing_customers",
    "hq_marketing_turns",
  ])
    await hq.db.exec(`DELETE FROM ${table}`).catch(() => {});

  const api = async (method, path, body, as = "ana") =>
    hq.call(method, `/marketing${path}`, { as, body });
  const ok = async (...args) => {
    const res = await api(...args);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const refused = async (status, ...args) => {
    const res = await api(...args);
    assert.equal(res.status, status, JSON.stringify(res.body));
    return res.body.error;
  };
  const connect = async (app, body) => {
    const res = await hq.call("POST", `/apps/${app}/connections`, {
      as: "ana",
      body,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.id;
  };

  const world = {
    hq,
    outside,
    api,
    ok,
    refused,
    connect,
    newHub: async (fields = {}, as = "ana") =>
      (
        await ok(
          "POST",
          "",
          { name: "Growth", domain: "shop.test", ...fields },
          as,
        )
      ).hub,
    hub: async (id) => (await ok("GET", `/${id}`)).hub,
    numbers: (id, days = 30) => ok("GET", `/${id}/numbers?days=${days}`),
    async withMeta(hubId, accountId = "act_1") {
      const connectionId = await connect("meta-ads", { secret: "meta-token" });
      const { hub } = await ok("POST", `/${hubId}/accounts`, {
        connectionId,
        accountId,
      });
      return { connectionId, hub };
    },
    async withStripe(hubId, { payFromHq = false } = {}) {
      const connectionId = await connect("stripe", {
        secret: "rk_test_1",
        webhookSecret: SIGNING_SECRET,
      });
      await ok("PUT", `/${hubId}/stripe`, { connectionId, payFromHq });
      return connectionId;
    },
    /** An event as Stripe sends it, signed. */
    async stripeSends(connectionId, type, object, { id, secret } = {}) {
      const raw = JSON.stringify({
        id: id ?? `evt_${crypto.randomBytes(6).toString("hex")}`,
        type,
        created: Math.floor(Date.now() / 1000),
        data: { object },
      });
      const t = Math.floor(Date.now() / 1000);
      const v1 = crypto
        .createHmac("sha256", secret ?? SIGNING_SECRET)
        .update(`${t}.${raw}`)
        .digest("hex");
      const { status } = await hq.call("POST", `/hooks/${connectionId}`, {
        raw,
        headers: { "Stripe-Signature": `t=${t},v1=${v1}` },
      });
      return status;
    },
    needsYou: async () =>
      (await hq.call("GET", "/needs-you", { as: "ana" })).body.pending,
    decide: async (id, decision = "approve", as = "ana") =>
      hq.call("POST", `/needs-you/${id}/decide`, { as, body: { decision } }),
    async close() {
      await hq.close();
      globalThis.fetch = realFetch;
    },
  };
  return world;
}

/** A campaign of Meta and what it did on some days. */
export const metaCampaign = (id, name, more = {}) => ({
  id,
  name,
  objective: "OUTCOME_SALES",
  status: "ACTIVE",
  daily_budget: "10000",
  ...more,
});
export const metaDay = (id, ago, { spend, value = 0, orders = 0 }) => ({
  campaign_id: id,
  campaign_name: `Campaign ${id}`,
  date_start: day(ago),
  spend: String(spend),
  impressions: "1000",
  clicks: "50",
  actions: [
    { action_type: "omni_purchase", value: String(orders) },
    { action_type: "offsite_conversion.fb_pixel_purchase", value: "999" },
  ],
  action_values: [{ action_type: "omni_purchase", value: String(value) }],
});
