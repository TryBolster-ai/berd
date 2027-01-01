import crypto from "node:crypto";
import { fromMeta, toMeta } from "../../workflows/connectors/money.mjs";
import { META_API } from "../../workflows/connectors/metaAds.mjs";
import { monthsOf } from "../days.mjs";
import { MarketingError } from "../errors.mjs";

const fingerprint = (email) =>
  crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

const get = (request, path, query) =>
  request({
    method: "GET",
    url: `${META_API}/${path}?${new URLSearchParams(query)}`,
  });

/** All pages. Meta also gives the address of the next one, with the token in it, which the
    vault takes out. */
async function all(request, path, query) {
  const rows = [];
  let after = "";
  do {
    const page = await get(request, path, {
      ...query,
      ...(after ? { after } : {}),
    });
    rows.push(...(page.data ?? []));
    after = page.paging?.next ? (page.paging.cursors?.after ?? "") : "";
  } while (after);
  return rows;
}

/** One number out of Meta's lists of `{ action_type, value }`. The first kind that is there
    counts: the same purchase is in several of them. */
const numberOf = (list, ...kinds) => {
  for (const kind of kinds) {
    const found = list?.find((a) => a.action_type === kind);
    if (found) return Number(found.value);
  }
  return 0;
};
const PURCHASE = ["omni_purchase", "offsite_conversion.fb_pixel_purchase"];
const sumsOf = (row) => ({
  spend: Number(row.spend ?? 0),
  impressions: Number(row.impressions ?? 0),
  clicks: Number(row.clicks ?? 0),
  conversions: numberOf(row.actions, ...PURCHASE),
  value: numberOf(row.action_values, ...PURCHASE),
});

/** What Meta knows about an ad account. See networks/index.mjs for what each part gives. */
export const meta = {
  connectorId: "meta-ads",
  name: "Meta",
  platforms: ["meta"],

  async listAccounts(request) {
    const accounts = await all(request, "me/adaccounts", {
      fields: "id,name,currency,timezone_name",
      limit: 100,
    });
    return accounts.map((a) => ({
      accountId: a.id,
      name: a.name || a.id,
      currency: a.currency,
      timeZone: a.timezone_name,
    }));
  },

  async read(request, { accountId, currency }, { from, to, recent }) {
    const campaigns = await all(request, `${accountId}/campaigns`, {
      fields: "id,name,objective,status,daily_budget",
      limit: 200,
    });
    const days = [];
    // Asked for half a year at once, Meta says that it is too much.
    for (const month of monthsOf(from, to))
      for (const row of await all(request, `${accountId}/insights`, {
        level: "campaign",
        time_increment: 1,
        time_range: JSON.stringify({ since: month.from, until: month.to }),
        fields:
          "campaign_id,campaign_name,spend,impressions,clicks,actions,action_values",
        limit: 500,
      }))
        days.push({
          campaignId: row.campaign_id,
          name: row.campaign_name,
          platform: "meta",
          day: row.date_start,
          ...sumsOf(row),
        });
    const ads = await all(request, `${accountId}/insights`, {
      level: "ad",
      time_range: JSON.stringify({ since: recent, until: to }),
      fields:
        "campaign_id,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,frequency,actions,action_values,video_p50_watched_actions",
      limit: 200,
    });
    return {
      campaigns: campaigns.map((c) => ({
        externalId: c.id,
        platform: "meta",
        name: c.name,
        // "OUTCOME_SALES" becomes "Sales".
        objective: String(c.objective ?? "")
          .replace(/^OUTCOME_/, "")
          .toLowerCase()
          .replace(/_/g, " ")
          .replace(/^./, (l) => l.toUpperCase()),
        status: c.status === "ACTIVE" ? "active" : "paused",
        dailyBudget: c.daily_budget ? fromMeta(c.daily_budget, currency) : null,
      })),
      days,
      ads: ads.map((ad) => ({
        externalId: ad.ad_id,
        campaignId: ad.campaign_id,
        name: ad.ad_name,
        adSet: { externalId: ad.adset_id, name: ad.adset_name },
        ...sumsOf(ad),
        frequency: Number(ad.frequency ?? 0),
        views3s: numberOf(ad.actions, "video_view"),
        viewsHalf: numberOf(ad.video_p50_watched_actions, "video_view"),
      })),
    };
  },

  async change(request, account, campaign, { status, dailyBudget }) {
    const change = {};
    if (status) change.status = status === "active" ? "ACTIVE" : "PAUSED";
    if (dailyBudget) {
      if (!campaign.dailyBudgetUsd)
        throw new MarketingError(
          "It has no daily budget of its own. Change it in Meta's Ads Manager.",
        );
      change.daily_budget = toMeta(dailyBudget, account.currency);
    }
    await request({
      method: "POST",
      url: `${META_API}/${campaign.externalId}`,
      headers: { "Content-Type": "application/json" },
      body: change,
    });
  },

  /** Tells Meta about a payment, so that it learns who buys. Of the person it gets only
      their click on its ad and a fingerprint of their email, which it can compare with the
      ones it knows and not read. HQ keeps neither. */
  sendPurchase: (request, { pixelId }, event) =>
    request({
      method: "POST",
      url: `${META_API}/${pixelId}/events`,
      headers: { "Content-Type": "application/json" },
      body: {
        data: [
          {
            event_name: "Purchase",
            event_time: Math.floor(Date.parse(event.at) / 1000),
            event_id: event.id,
            event_source_url: event.url,
            action_source: "website",
            user_data: {
              ...(event.email ? { em: [fingerprint(event.email)] } : {}),
              fbc: `fb.1.${Date.parse(event.clickedAt)}.${event.clickId}`,
            },
            custom_data: { value: event.amount, currency: event.currency },
          },
        ],
      },
    }),
};
