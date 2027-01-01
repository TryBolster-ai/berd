import { MarketingError } from "../errors.mjs";
import { newId } from "../ids.mjs";
import { AD_PLATFORMS } from "../store.mjs";

const OPS = {
  pause: () => ({ status: "paused" }),
  enable: () => ({ status: "active" }),
  raise_15: (c) => ({ dailyBudget: Math.round(c.dailyBudgetUsd * 1.15) }),
};

/** Campaigns of the linked accounts, which change in the ad network, and plans, which are
    only here until somebody creates them there. */
export const campaignRoutes = ({ accounts }) => {
  const campaignOf = (hub, id) => {
    const campaign = hub.campaigns.find((c) => c.id === id);
    if (!campaign) throw new MarketingError("Campaign not found", 404);
    return campaign;
  };
  return {
    "POST campaigns": async ({ body, edit }) => {
      const { name, platform, objective, dailyBudgetUsd, creativeIds } =
        await body();
      const title = String(name ?? "")
        .trim()
        .slice(0, 120);
      if (!title) throw new MarketingError("Enter a name");
      if (!AD_PLATFORMS.includes(platform))
        throw new MarketingError("Choose an ad network");
      const budget = Number(dailyBudgetUsd);
      if (!(budget >= 1))
        throw new MarketingError("Enter a daily budget of at least 1");
      const campaign = {
        id: newId("cmp"),
        name: title,
        platform,
        objective: String(objective || "Sales").slice(0, 60),
        status: "planned",
        dailyBudgetUsd: budget,
        creativeIds: Array.isArray(creativeIds) ? creativeIds.map(String) : [],
        adSets: [],
      };
      await edit((hub) => ({ campaigns: [campaign, ...hub.campaigns] }));
      return { campaign };
    },

    /** One that does not work does not stop the others. Each says why. */
    "POST campaigns/bulk": async ({ hub, body, personId, manage }) => {
      const { ids = [], op } = await body();
      if (!Object.hasOwn(OPS, op))
        throw new MarketingError("HQ does not know that action");
      manage();
      const failed = [];
      for (const campaign of hub.campaigns.filter((c) => ids.includes(c.id))) {
        try {
          await accounts.changeCampaign(
            hub,
            campaign.id,
            OPS[op](campaign),
            personId,
          );
        } catch (err) {
          failed.push({
            name: campaign.name,
            error: err.statusCode
              ? err.message
              : "The ad network could not be reached",
          });
        }
      }
      return { failed };
    },

    "PATCH campaigns/:id": async ({ hub, params, body, personId, manage }) => {
      const { status, dailyBudgetUsd } = await body();
      if (campaignOf(hub, params.id).accountId) manage();
      await accounts.changeCampaign(
        hub,
        params.id,
        {
          status,
          dailyBudget:
            dailyBudgetUsd === undefined ? undefined : Number(dailyBudgetUsd),
        },
        personId,
      );
    },

    "DELETE campaigns/:id": async ({ hub, params, edit }) => {
      if (campaignOf(hub, params.id).status !== "planned")
        throw new MarketingError(
          "Delete it in the ad network. HQ only deletes plans.",
        );
      await edit((now) => ({
        campaigns: now.campaigns.filter((c) => c.id !== params.id),
      }));
    },
  };
};
