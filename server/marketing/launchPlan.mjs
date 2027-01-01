import { AD_PLATFORMS } from "./store.mjs";
import { MarketingError } from "./errors.mjs";
import { newId } from "./ids.mjs";

const letters = (text) => text.replace(/[^a-zA-Z0-9]+/g, "");

/**
 * One planned campaign for each network, with a name and a link for every ad: one for each
 * hook in each shape.
 *
 * HQ does not create them there. Somebody uploads the ads with these names, and from then
 * on HQ knows which campaign and which cut each of them is, by the names and the links.
 * This used to say that the ads were live.
 */
export function planLaunch(hub, creative, options, now = new Date()) {
  const platforms = (options.platforms ?? creative.platforms).filter((p) =>
    AD_PLATFORMS.includes(p),
  );
  if (!platforms.length)
    throw new MarketingError("Choose at least one ad network");
  const ratios = options.ratios?.length ? options.ratios : creative.ratios;
  const hooks = creative.hooks.length ? creative.hooks : [{}];
  const dailyBudgetUsd = Number(options.dailyBudgetUsd);
  if (!(dailyBudgetUsd >= 1))
    throw new MarketingError("Enter a daily budget of at least 1");

  let landing;
  try {
    landing = new URL(creative.landingUrl || `https://${hub.domain}/`);
  } catch {
    throw new MarketingError("The landing page of this cut is not an address");
  }
  const month = now.toISOString().slice(0, 7).replace("-", "");
  const creator = letters(creative.creator).slice(0, 10) || "Team";
  const adName = (hook, ratio) =>
    `${month}_${letters(creative.code)}_H${hook + 1}_${creator}_${ratio.replace(":", "x")}`;
  const linkOf = (platform, campaign, ad) => {
    const link = new URL(landing);
    for (const [key, value] of Object.entries({
      utm_source: platform,
      utm_medium: "paid",
      utm_campaign: campaign,
      utm_content: ad,
    }))
      link.searchParams.set(key, value);
    return link.href;
  };

  return platforms.map((platform) => {
    const utmCampaign = `${platform}-${creative.code}`.toLowerCase();
    const audience = String(options.audience ?? "").trim();
    return {
      id: newId("cmp"),
      name: `${creative.code} ${creative.title}`.slice(0, 80),
      platform,
      objective: String(options.objective || "Sales"),
      status: "planned",
      dailyBudgetUsd,
      utmCampaign,
      creativeIds: [creative.id],
      adSets: [
        {
          id: newId("as"),
          name: audience || "Ad set 1",
          ads: hooks.flatMap((_, hook) =>
            ratios.map((ratio) => {
              const name = adName(hook, ratio);
              return {
                id: newId("ad"),
                name,
                ratio,
                utmUrl: linkOf(platform, utmCampaign, name.toLowerCase()),
              };
            }),
          ),
        },
      ],
    };
  });
}
