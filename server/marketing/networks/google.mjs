import { GOOGLE_ADS_API } from "../../workflows/connectors/googleAds.mjs";
import { MarketingError } from "../errors.mjs";

const MICROS = 1_000_000;
const KINDS = {
  SEARCH: "Search",
  DISPLAY: "Display",
  SHOPPING: "Shopping",
  VIDEO: "Video",
  PERFORMANCE_MAX: "Performance Max",
  DEMAND_GEN: "Demand Gen",
  MULTI_CHANNEL: "App",
};

// A video campaign is YouTube to the people who make it.
const platformOf = (campaign) =>
  campaign.advertisingChannelType === "VIDEO" ? "youtube" : "google";

/** `via` is the manager account that HQ reaches the account through, or itself. */
const post = (request, { accountId, via }, path, body) =>
  request({
    method: "POST",
    url: `${GOOGLE_ADS_API}/customers/${accountId}/${path}`,
    headers: {
      "Content-Type": "application/json",
      ...(via && via !== accountId ? { "login-customer-id": via } : {}),
    },
    body,
  });

async function search(request, account, query) {
  const rows = [];
  let pageToken;
  do {
    const page = await post(request, account, "googleAds:search", {
      query,
      pageToken,
    });
    rows.push(...(page.results ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return rows;
}

/** What Google Ads knows about an account. Its ads are not read, so the cuts in the factory
    have no numbers from Google: only Meta gives the name of an ad that HQ knows a cut by. */
export const google = {
  connectorId: "google-ads",
  name: "Google Ads",
  platforms: ["google", "youtube"],

  /** The accounts that the service account was invited to, and those under a manager. */
  async listAccounts(request) {
    const { resourceNames = [] } = await request({
      method: "GET",
      url: `${GOOGLE_ADS_API}/customers:listAccessibleCustomers`,
    });
    const found = new Map();
    for (const name of resourceNames) {
      const root = name.split("/")[1];
      const below = await search(
        request,
        { accountId: root, via: root },
        `SELECT customer_client.id, customer_client.descriptive_name,
           customer_client.currency_code, customer_client.time_zone
         FROM customer_client
         WHERE customer_client.manager = FALSE AND customer_client.status = 'ENABLED'`,
      );
      for (const { customerClient: c } of below)
        if (!found.has(String(c.id)))
          found.set(String(c.id), {
            accountId: String(c.id),
            name: c.descriptiveName || String(c.id),
            currency: c.currencyCode,
            timeZone: c.timeZone,
            via: root,
          });
    }
    return [...found.values()];
  },

  async read(request, account, { from, to }) {
    const campaigns = await search(
      request,
      account,
      `SELECT campaign.id, campaign.name, campaign.status,
         campaign.advertising_channel_type, campaign_budget.resource_name,
         campaign_budget.amount_micros, campaign_budget.explicitly_shared
       FROM campaign WHERE campaign.status != 'REMOVED'`,
    );
    const days = await search(
      request,
      account,
      `SELECT campaign.id, campaign.name, campaign.advertising_channel_type,
         segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks,
         metrics.conversions, metrics.conversions_value
       FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}'`,
    );
    return {
      campaigns: campaigns.map(({ campaign, campaignBudget: budget }) => ({
        externalId: String(campaign.id),
        platform: platformOf(campaign),
        name: campaign.name,
        objective: KINDS[campaign.advertisingChannelType] ?? "Other",
        status: campaign.status === "ENABLED" ? "active" : "paused",
        dailyBudget: budget?.amountMicros
          ? Number(budget.amountMicros) / MICROS
          : null,
        budgetId: budget?.resourceName ?? null,
        sharedBudget: Boolean(budget?.explicitlyShared),
      })),
      days: days.map(({ campaign, segments, metrics = {} }) => ({
        campaignId: String(campaign.id),
        name: campaign.name,
        platform: platformOf(campaign),
        day: segments.date,
        spend: Number(metrics.costMicros ?? 0) / MICROS,
        impressions: Number(metrics.impressions ?? 0),
        clicks: Number(metrics.clicks ?? 0),
        conversions: Number(metrics.conversions ?? 0),
        value: Number(metrics.conversionsValue ?? 0),
      })),
      ads: [],
    };
  },

  async change(request, account, campaign, { status, dailyBudget }) {
    if (dailyBudget) {
      if (campaign.sharedBudget)
        throw new MarketingError(
          "It shares its budget with other campaigns. Change it in Google Ads.",
        );
      if (!campaign.budgetId)
        throw new MarketingError("It has no daily budget that HQ can change.");
      await post(request, account, "campaignBudgets:mutate", {
        operations: [
          {
            updateMask: "amount_micros",
            update: {
              resourceName: campaign.budgetId,
              // Google takes only whole cents.
              amountMicros: String(Math.round(dailyBudget * 100) * 10_000),
            },
          },
        ],
      });
    }
    if (status)
      await post(request, account, "campaigns:mutate", {
        operations: [
          {
            updateMask: "status",
            update: {
              resourceName: `customers/${account.accountId}/campaigns/${campaign.externalId}`,
              status: status === "active" ? "ENABLED" : "PAUSED",
            },
          },
        ],
      });
  },
};
