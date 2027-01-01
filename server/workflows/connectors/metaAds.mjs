/** Meta ends a version about two years after it came out. This one came out in
    November 2026. */
export const META_API = "https://graph.facebook.com/v27.0";

/**
 * Meta's ad accounts, for Marketing. It has no triggers or actions, so workflows do not
 * offer it: what changes an ad costs money, and Marketing has somebody decide about that.
 *
 * The token is one of a system user, which belongs to the company and does not end when a
 * person leaves. HQ has no "Sign in with Facebook": Meta gives that only to apps that it
 * reviewed.
 */
export const metaAds = {
  id: "meta-ads",
  name: "Meta Ads",
  description:
    "Facebook and Instagram ads: what they cost and bring in, and pausing them from Marketing.",
  connection: {
    fields: [],
    secret: {
      label: "Access token",
      help: "In Meta's Business settings, under System users, give one your ad account and make a token with ads_read. Add ads_management to pause campaigns and change budgets from HQ.",
      required: true,
    },
    vault: () => ({
      allowedDomains: ["graph.facebook.com"],
      injectMode: "bearer",
    }),
    /** Meta says it in the answer, and not always with the status 401. */
    refused: (body, status) => status === 401 || body?.error?.code === 190,
  },
  check: (request) =>
    request({ method: "GET", url: `${META_API}/me?fields=id` }),
  triggers: [],
  actions: [],
};
