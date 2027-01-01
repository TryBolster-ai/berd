import { google } from "./google.mjs";
import { meta } from "./meta.mjs";

/**
 * The ad networks that HQ really works with. To add one, write a connector for its key in
 * workflows/connectors, and a file here with
 *
 *   connectorId, name, platforms   the app that connects it, and what its campaigns are
 *   listAccounts(request)          [{ accountId, name, currency, timeZone }]
 *   read(request, account, { from, to, recent })   { campaigns, days, ads }, of the days
 *                                  `from` to `to`. Ads are summed up since `recent`.
 *                                  Days name their campaign, which may be deleted by now
 *   change(request, account, campaign, { status, dailyBudget })
 *                                  does it there, or throws why not
 *
 * `request` sends with the key from the vault and throws what the network answered. Amounts
 * are in the currency of the account.
 *
 * TikTok, X, Microsoft and LinkedIn are not here. HQ used to show them, and these two, as
 * connected with any key or none, and made up their spend and sales. Campaigns on them can
 * be planned here, and say that HQ cannot read them yet.
 */
export const NETWORKS = [meta, google];

export const networkFor = (platform) =>
  NETWORKS.find((n) => n.platforms.includes(platform)) ?? null;
