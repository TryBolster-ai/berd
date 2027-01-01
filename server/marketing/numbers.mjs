import { addDays, daysBetween, today } from "./days.mjs";
import { sampleDays } from "./samples.mjs";
import { AD_PLATFORMS } from "./store.mjs";

const SUMS = [
  "spend",
  "impressions",
  "clicks",
  "conversions",
  "value",
  "revenue",
  "orders",
];
const nothing = () => Object.fromEntries(SUMS.map((k) => [k, 0]));
const add = (sum, row) => {
  for (const key of SUMS) sum[key] += row[key] ?? 0;
  return sum;
};
const cents = (n) => Math.round(n * 100) / 100;
/** A sum with what follows from it. What cannot be worked out is null, never zero: no
    sales yet is not the same as sales that cost nothing. */
const worked = (sum) => ({
  ...Object.fromEntries(SUMS.map((k) => [k, cents(sum[k])])),
  roas: sum.spend > 0 ? cents(sum.revenue / sum.spend) : null,
  networkRoas: sum.spend > 0 ? cents(sum.value / sum.spend) : null,
  cpa: sum.orders > 0 ? cents(sum.spend / sum.orders) : null,
  networkCpa: sum.conversions > 0 ? cents(sum.spend / sum.conversions) : null,
});

/** What links call a platform. */
const PLATFORM_NAMES = {
  facebook: "meta",
  fb: "meta",
  instagram: "meta",
  ig: "meta",
  adwords: "google",
  twitter: "x",
  microsoft: "bing",
};
/** The ad network a visitor came from, or null. A newsletter is a source too, and its sales
    are not what the ads brought in. */
const platformOf = ({ clickSource, utmSource }) => {
  const name = String(clickSource || utmSource || "").toLowerCase();
  const platform = PLATFORM_NAMES[name] ?? name;
  return AD_PLATFORMS.includes(platform) ? platform : null;
};

/** Finds the campaign that a link named: by the id its network puts in, or by its name. */
function campaignFinder(campaigns) {
  const byKey = new Map();
  for (const c of campaigns)
    for (const key of [c.name, c.externalId, c.utmCampaign])
      if (key) byKey.set(String(key).trim().toLowerCase(), c);
  return (name) =>
    byKey.get(
      String(name ?? "")
        .trim()
        .toLowerCase(),
    ) ?? null;
}

/**
 * What the ads of a hub cost and brought in, counted from single days.
 *
 * There are two answers to "what did it bring in", and the screens show both. `value` and
 * `conversions` are what the ad network says, which counts a sale for itself when somebody
 * only saw the ad. `revenue` and `orders` are what HQ counted: payments in Stripe, or what
 * the website reported while no Stripe account is linked, whose visitor came from an ad.
 */
export function createNumbers({ db, payments }) {
  const networkDays = async (hub, from, to) => {
    const idOf = new Map(
      hub.campaigns.map((c) => [`${c.accountId} ${c.externalId}`, c.id]),
    );
    const rows = await db.queryAll(
      "SELECT * FROM hq_marketing_days WHERE hub_id = ? AND day >= ? AND day <= ?",
      [hub.id, from, to],
    );
    return rows.map((r) => ({
      ...r,
      campaignId: idOf.get(`${r.account_id} ${r.campaign_id}`),
    }));
  };

  /** Sales that came from an ad or a link, with the day in the time zone of the ads. */
  const sales = async (hub, from, to) => {
    const range = [`${addDays(from, -1)}T`, `${addDays(to, 2)}T`];
    const found = hub.commissionConfig.stripeConnectionId
      ? await payments.between(hub.id, ...range)
      : (
          await db.queryAll(
            `SELECT * FROM hq_marketing_events
             WHERE hub_id = ? AND revenue_usd > 0 AND created_at >= ? AND created_at < ?`,
            [hub.id, ...range],
          )
        ).map((r) => ({
          at: r.created_at,
          amount: Number(r.revenue_usd),
          currency: r.currency,
          source: {
            clickSource: r.click_source,
            utmSource: r.utm_source,
            utmCampaign: r.utm_campaign,
          },
        }));
    return found
      .map((s) => ({ ...s, day: today(hub.timeZone, new Date(s.at)) }))
      .filter((s) => s.day >= from && s.day <= to);
  };

  /** Where HQ's own count comes from, and since which day. Both are null while nothing
      came in yet: then it has counted nothing, which is not the same as no sales. A
      linked Stripe account used to be enough, so a hub showed a return of 0.00x from that
      moment on, until the first payment. */
  const counting = async (hub) => {
    if (hub.sample) return { countedFrom: "sample", countedSince: null };
    const isStripe = Boolean(hub.commissionConfig.stripeConnectionId);
    const first = isStripe
      ? await payments.first(hub.id)
      : (
          await db.queryOne(
            "SELECT MIN(created_at) AS at FROM hq_marketing_events WHERE hub_id = ?",
            [hub.id],
          )
        )?.at;
    return first
      ? {
          countedFrom: isStripe ? "stripe" : "website",
          countedSince: today(hub.timeZone, new Date(first)),
        }
      : { countedFrom: null, countedSince: null };
  };

  const rowsOf = async (hub, from, to) => {
    if (hub.sample) return { rows: sampleDays(hub, from, to), other: {} };
    const findCampaign = campaignFinder(hub.campaigns);
    const rows = await networkDays(hub, from, to);
    // Money in another currency cannot be added up with the rest. It is told apart.
    const other = {};
    for (const s of await sales(hub, from, to)) {
      if (s.currency !== hub.currency) {
        other[s.currency] = cents((other[s.currency] ?? 0) + s.amount);
        continue;
      }
      const campaign = findCampaign(s.source.utmCampaign);
      const platform = campaign?.platform ?? platformOf(s.source);
      // Somebody who came by themselves is a sale, and none of the ads'.
      if (!platform) continue;
      rows.push({
        campaignId: campaign?.id ?? null,
        platform,
        day: s.day,
        revenue: s.amount,
        orders: 1,
      });
    }
    return { rows, other };
  };

  const sumsBy = (rows, keyOf) => {
    const sums = new Map();
    for (const row of rows) {
      const key = keyOf(row);
      if (key) sums.set(key, add(sums.get(key) ?? nothing(), row));
    }
    return Object.fromEntries(
      [...sums].map(([key, sum]) => [key, worked(sum)]),
    );
  };

  return {
    /** The last `days` days up to today, and the same time before that. */
    async of(hub, days) {
      const to = today(hub.timeZone);
      const from = addDays(to, 1 - days);
      const { rows, other } = await rowsOf(hub, addDays(from, -days), to);
      const now = rows.filter((r) => r.day >= from);
      const before = rows.filter((r) => r.day < from);
      const platforms = new Map(hub.campaigns.map((c) => [c.id, c.platform]));
      const platform = (r) => r.platform ?? platforms.get(r.campaignId);
      const byDay = sumsBy(now, (r) => r.day);
      return {
        currency: hub.currency,
        from,
        to,
        ...(await counting(hub)),
        total: worked(now.reduce(add, nothing())),
        before: before.length ? worked(before.reduce(add, nothing())) : null,
        campaigns: sumsBy(now, (r) => r.campaignId),
        platforms: sumsBy(now, platform),
        days: daysBetween(from, to).map((day) => ({
          day,
          ...(byDay[day] ?? worked(nothing())),
        })),
        otherCurrencies: other,
      };
    },
  };
}
