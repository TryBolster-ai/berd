import { isToken, newId, newToken } from "./ids.mjs";
import { NO_METRICS } from "./creatives.mjs";
import { defaultRules } from "./rules.mjs";
import { isSample, sampleData } from "./samples.mjs";

export const AD_PLATFORMS = [
  "meta",
  "google",
  "bing",
  "x",
  "tiktok",
  "linkedin",
  "youtube",
];

const HUB_TABLE = `
  CREATE TABLE IF NOT EXISTS hq_marketing_hubs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    domain TEXT NOT NULL DEFAULT '',
    product_id TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    monthly_budget_usd REAL NOT NULL DEFAULT 25000,
    target_roas REAL NOT NULL DEFAULT 3.2,
    target_cac_usd REAL NOT NULL DEFAULT 140,
    auto_scale_limit_usd REAL NOT NULL DEFAULT 500,
    accounts_json TEXT NOT NULL DEFAULT '[]',
    campaigns_json TEXT NOT NULL DEFAULT '[]',
    creatives_json TEXT NOT NULL DEFAULT '[]',
    swipes_json TEXT NOT NULL DEFAULT '[]',
    objections_json TEXT NOT NULL DEFAULT '[]',
    partners_json TEXT NOT NULL DEFAULT '[]',
    rules_json TEXT NOT NULL DEFAULT '[]',
    rule_runs_json TEXT NOT NULL DEFAULT '[]',
    commission_config_json TEXT NOT NULL DEFAULT '{}',
    owner_id TEXT NOT NULL,
    visibility TEXT NOT NULL DEFAULT 'company',
    members_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`;

const TABLES = [
  HUB_TABLE,
  // What visitors did on the company's website. Anyone can send these.
  `CREATE TABLE IF NOT EXISTS hq_marketing_events (
    id TEXT PRIMARY KEY,
    hub_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    click_id TEXT NOT NULL DEFAULT '',
    click_source TEXT NOT NULL DEFAULT '',
    utm_source TEXT NOT NULL DEFAULT '',
    utm_campaign TEXT NOT NULL DEFAULT '',
    utm_content TEXT NOT NULL DEFAULT '',
    ref_code TEXT NOT NULL DEFAULT '',
    revenue_usd REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    emq_score REAL NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS idx_hq_marketing_events ON hq_marketing_events(hub_id, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_hq_marketing_visitors ON hq_marketing_events(hub_id, session_id)",
  // What an ad network says about one campaign on one day.
  `CREATE TABLE IF NOT EXISTS hq_marketing_days (
    hub_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    day TEXT NOT NULL,
    spend DOUBLE PRECISION NOT NULL,
    impressions DOUBLE PRECISION NOT NULL,
    clicks DOUBLE PRECISION NOT NULL,
    conversions DOUBLE PRECISION NOT NULL,
    value DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (hub_id, account_id, campaign_id, day)
  )`,
  // Payments that Stripe told about, signed. The id is the one of Stripe, so the same
  // payment never counts twice, however often and as whatever event it comes.
  `CREATE TABLE IF NOT EXISTS hq_marketing_payments (
    hub_id TEXT NOT NULL,
    id TEXT NOT NULL,
    customer TEXT NOT NULL,
    intent TEXT NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    refunded DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency TEXT NOT NULL,
    commission DOUBLE PRECISION NOT NULL DEFAULT 0,
    ref_code TEXT NOT NULL DEFAULT '',
    source_json TEXT NOT NULL DEFAULT '{}',
    paid_at TEXT NOT NULL,
    PRIMARY KEY (hub_id, id)
  )`,
  // Where a customer with a subscription came from, for the invoices that follow.
  `CREATE TABLE IF NOT EXISTS hq_marketing_customers (
    hub_id TEXT NOT NULL,
    customer TEXT NOT NULL,
    source_json TEXT NOT NULL,
    PRIMARY KEY (hub_id, customer)
  )`,
  // Whose turn it was last, so that two servers do not do the same thing.
  `CREATE TABLE IF NOT EXISTS hq_marketing_turns (
    hub_id TEXT NOT NULL,
    what TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (hub_id, what)
  )`,
];
const HUB_PARTS = TABLES.map((t) => /EXISTS (hq_marketing_\w+) \(/.exec(t)?.[1])
  .filter(Boolean)
  .filter((t) => t !== "hq_marketing_hubs");

function parse(raw, fallback) {
  try {
    return JSON.parse(raw || "") ?? fallback;
  } catch {
    return fallback;
  }
}

/** Where each part of a hub is stored: its column, and whether it is JSON. */
const COLUMNS = {
  name: ["name"],
  domain: ["domain"],
  productId: ["product_id"],
  status: ["status"],
  monthlyBudgetUsd: ["monthly_budget_usd"],
  targetRoas: ["target_roas"],
  targetCacUsd: ["target_cac_usd"],
  autoScaleLimitUsd: ["auto_scale_limit_usd"],
  accounts: ["accounts_json", "json"],
  campaigns: ["campaigns_json", "json"],
  creatives: ["creatives_json", "json"],
  swipes: ["swipes_json", "json"],
  objections: ["objections_json", "json"],
  partners: ["partners_json", "json"],
  rules: ["rules_json", "json"],
  ruleRuns: ["rule_runs_json", "json"],
  commissionConfig: ["commission_config_json", "json"],
  visibility: ["visibility"],
  members: ["members_json", "json"],
};

const DEFAULT_CONFIG = {
  /** What a hub counts in until an ad account is linked, which then decides. */
  currency: "USD",
  affiliatePct: 20,
  recurringMonths: 12,
  cookieWindowDays: 60,
  optimizerCadence: "manual",
  /** The Stripe connection whose payments count here. */
  stripeConnectionId: null,
  /** Whether an approved payout is sent by HQ. */
  payFromHq: false,
  extensionToken: null,
};

/** A campaign that somebody planned here and that is on no network yet. Older ones have
    numbers of test buttons and say that they are running, which none of them ever was. */
const asPlan = ({
  id,
  name,
  platform,
  objective,
  dailyBudgetUsd,
  creativeIds,
  adSets,
  utmCampaign,
}) => ({
  id,
  name,
  platform,
  objective,
  status: "planned",
  dailyBudgetUsd,
  creativeIds: creativeIds ?? [],
  adSets: adSets ?? [],
  utmCampaign,
});

/**
 * A hub as the rest of HQ sees it. Nothing in it is made up: what is not known is not
 * there. This used to fill in match scores, ad sets, curves of who kept watching and a
 * comment by somebody who does not work at the company.
 *
 * Amounts are called "Usd" everywhere from when there was only that. They are in
 * `currency`.
 */
function toHub(row) {
  if (!row) return null;
  const hub = {
    id: row.id,
    name: row.name,
    domain: row.domain,
    productId: row.product_id || null,
    status: row.status,
    monthlyBudgetUsd: Number(row.monthly_budget_usd),
    targetRoas: Number(row.target_roas),
    targetCacUsd: Number(row.target_cac_usd),
    autoScaleLimitUsd: Number(row.auto_scale_limit_usd),
    accounts: parse(row.accounts_json, []),
    campaigns: parse(row.campaigns_json, []),
    creatives: parse(row.creatives_json, []).map((c) => ({
      ...c,
      metrics: c.metrics ?? NO_METRICS,
      media: c.media ?? null,
      assets: c.assets ?? (c.media ? [c.media] : []),
      comments: c.comments ?? [],
    })),
    swipes: parse(row.swipes_json, []),
    objections: parse(row.objections_json, []),
    partners: parse(row.partners_json, []).map((p) => ({
      ...p,
      stripeConnectAccountId: p.stripeConnectAccountId ?? "",
      // Without `by` it is one of those that only looked paid.
      payouts: (p.payouts ?? []).filter((paid) => paid.by),
      pendingPayout: p.pendingPayout ?? null,
    })),
    rules: parse(row.rules_json, []),
    ruleRuns: parse(row.rule_runs_json, []),
    commissionConfig: {
      ...DEFAULT_CONFIG,
      ...parse(row.commission_config_json, {}),
    },
    ownerId: row.owner_id,
    visibility: row.visibility === "private" ? "private" : "company",
    members: parse(row.members_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  const sample = isSample(hub);
  const accounts = sample
    ? hub.accounts
    : hub.accounts.filter((a) => a.connectionId);
  return {
    ...hub,
    sample,
    accounts,
    campaigns: hub.campaigns.map((c) =>
      sample ? { adSets: [], ...c } : c.accountId ? c : asPlan(c),
    ),
    currency: accounts[0]?.currency ?? hub.commissionConfig.currency,
    timeZone: accounts[0]?.timeZone ?? "UTC",
  };
}

/** What a list of hubs needs to know about one. */
export const summaryOf = (hub) => ({
  id: hub.id,
  name: hub.name,
  domain: hub.domain,
  productId: hub.productId,
  status: hub.status,
  visibility: hub.visibility,
  ownerId: hub.ownerId,
  sample: hub.sample,
  updatedAt: hub.updatedAt,
});

export const canSee = (hub, personId) =>
  Boolean(hub) &&
  (hub.visibility === "company" ||
    hub.ownerId === personId ||
    hub.members.some((m) => m.personId === personId));

export function createStore(db) {
  const read = async (from, sql, params) =>
    (await from.queryAll(`SELECT * FROM hq_marketing_hubs ${sql}`, params)).map(
      toHub,
    );
  const write = (to, id, patch) => {
    const parts = Object.entries(patch).filter(([key]) => COLUMNS[key]);
    const values = parts.map(([key, value]) =>
      COLUMNS[key][1] ? JSON.stringify(value) : value,
    );
    return to.exec(
      `UPDATE hq_marketing_hubs SET ${[...parts.map(([key]) => `${COLUMNS[key][0]} = ?`), "updated_at = ?"].join(", ")} WHERE id = ?`,
      [...values, new Date().toISOString(), id],
    );
  };

  const store = {
    async ensureSchema() {
      for (const table of TABLES) await db.exec(table);
      // What the old test buttons made, and what came as from Stripe without a signature.
      await db.exec(
        `DELETE FROM hq_marketing_events WHERE event_type = 'capi_forward'
           OR session_id LIKE 'sim!_%' ESCAPE '!' OR payload_json LIKE '%"stripeEventId":"%'`,
      );
      // Links from before are replaced: they could be worked out from the hub's id.
      for (const { id } of await db.queryAll(
        "SELECT id FROM hq_marketing_hubs",
      ))
        await store.change(id, (hub) => {
          const without = (items, key, prefix) =>
            items.some((it) => !isToken(it[key])) &&
            items.map((it) =>
              isToken(it[key]) ? it : { ...it, [key]: newToken(prefix) },
            );
          const creatives = without(hub.creatives, "shareToken", "cr");
          const partners = without(hub.partners, "portalToken", "pt");
          return {
            ...(creatives && { creatives }),
            ...(partners && { partners }),
            ...(!isToken(hub.commissionConfig.extensionToken) && {
              commissionConfig: {
                ...hub.commissionConfig,
                extensionToken: newToken("ext"),
              },
            }),
          };
        });
    },

    /** The hubs somebody may open. The demo workspace gets its sample hub here. A real
        company starts with none and makes its own. */
    async listFor(personId) {
      let hubs = await read(db, "ORDER BY created_at ASC");
      if (!hubs.length && (await store.isDemo())) {
        await store.create({
          name: "Growth & Ad Factory",
          domain: "bolsterbuilt.com",
          ownerId: "elena",
          ...sampleData(),
        });
        hubs = await read(db, "ORDER BY created_at ASC");
      }
      return hubs.filter((h) => canSee(h, personId));
    },
    all: () => read(db, "ORDER BY created_at ASC"),

    /** The demo is its people. */
    async isDemo() {
      const people = await db.queryAll(
        "SELECT id FROM users WHERE id IN ('sarah', 'priya', 'elena', 'devon')",
      );
      return people.length === 4;
    },

    get: async (id) =>
      (await read(db, "WHERE id = ?", [String(id)]))[0] ?? null,

    async create({
      name,
      domain = "",
      productId = null,
      monthlyBudgetUsd = 0,
      targetRoas = 3,
      targetCacUsd = 0,
      autoScaleLimitUsd = 0,
      ownerId,
      visibility = "company",
      ...content
    }) {
      const id = newId("mkt");
      const now = new Date().toISOString();
      await db.exec(
        `INSERT INTO hq_marketing_hubs (id, name, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [id, name, ownerId, now, now],
      );
      const withToken = (items = [], key, prefix) =>
        items.map((it) => ({ ...it, [key]: newToken(prefix) }));
      await write(db, id, {
        domain,
        productId,
        monthlyBudgetUsd,
        targetRoas,
        targetCacUsd,
        autoScaleLimitUsd,
        visibility,
        rules: defaultRules(),
        commissionConfig: {
          ...DEFAULT_CONFIG,
          extensionToken: newToken("ext"),
        },
        ...content,
        creatives: withToken(content.creatives, "shareToken", "cr"),
        partners: withToken(content.partners, "portalToken", "pt"),
      });
      return store.get(id);
    },

    /**
     * Changes a hub by what it is now. `change(hub)` gives the parts that are different,
     * and only those are written. The whole hub used to be written from a copy that was
     * read before, so a click on the website could undo what somebody had just typed.
     *
     * It may run more than once, so it must do nothing but work out the change.
     */
    change: (id, change) =>
      db.transaction(async (tx) => {
        const [hub] = await read(tx, `WHERE id = ?${tx.rowLock}`, [id]);
        if (!hub) return null;
        const patch = await change(hub);
        if (patch && Object.keys(patch).length) await write(tx, id, patch);
        return (await read(tx, "WHERE id = ?", [id]))[0];
      }),

    async remove(id) {
      await db.exec("DELETE FROM hq_marketing_hubs WHERE id = ?", [id]);
      for (const table of HUB_PARTS)
        await db.exec(`DELETE FROM ${table} WHERE hub_id = ?`, [id]);
    },

    /** The one that has something with this link or approval. They are random, so looking
        for the text finds the right hub, and the caller looks in it. */
    async findWith(part, text) {
      const key = String(text ?? "");
      if (!/^[\w-]{8,}$/.test(key)) return null;
      const [column] = COLUMNS[part];
      const hubs = await read(db, `WHERE ${column} LIKE ? ESCAPE '!'`, [
        `%"${key.replace(/_/g, "!_")}"%`,
      ]);
      return hubs[0] ?? null;
    },

    /** Whether it is time for something again. Only one server gets a yes. */
    takeTurn: (hubId, what, everyMs, now = Date.now()) =>
      db.transaction(async (tx) => {
        await tx.exec(
          "INSERT INTO hq_marketing_turns (hub_id, what, at) VALUES (?, ?, '') ON CONFLICT (hub_id, what) DO NOTHING",
          [hubId, what],
        );
        const { at } = await tx.queryOne(
          `SELECT at FROM hq_marketing_turns WHERE hub_id = ? AND what = ?${tx.rowLock}`,
          [hubId, what],
        );
        if (at && now - Date.parse(at) < everyMs) return false;
        await tx.exec(
          "UPDATE hq_marketing_turns SET at = ? WHERE hub_id = ? AND what = ?",
          [new Date(now).toISOString(), hubId, what],
        );
        return true;
      }),
  };
  return store;
}
