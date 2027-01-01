import { MarketingError } from "./errors.mjs";
import { applyRules } from "./rules.mjs";

const BUDGET_TOOL = "ads.set_daily_budget";
const PAYOUT_TOOL = "stripe.payout_partner";

const money = (amount, currency) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
    amount,
  );

/**
 * What Marketing does not do before a person agreed in "Needs you": raise a budget because
 * a rule says so, and pay a partner. Both are about money, so an admin decides, and nobody
 * can have them approved by themselves from then on.
 *
 * What was asked is kept with the campaign or the partner, and exactly that is done. It
 * used to ask and then do nothing for budgets, and for a partner pay whatever was owed by
 * the time somebody agreed.
 */
export function createApprovals({
  db,
  store,
  numbers,
  accounts,
  payments,
  payouts,
  orgGovernance,
  broadcast,
}) {
  const tell = (hubId) => broadcast("marketing_changed", { hubId });

  /** Who an item can go to, by who reports to whom. */
  const workspace = async () => {
    const read = async (table) =>
      (
        await db.queryAll(`SELECT id, name, handle, reports_to FROM ${table}`)
      ).map(({ reports_to, ...one }) => ({
        ...one,
        reportsTo: reports_to ?? null,
      }));
    return { people: await read("users"), agents: await read("agents") };
  };
  const ask = async (item) =>
    orgGovernance.createEscalation(
      { category: "financial", financial: true, scope: "#marketing", ...item },
      await workspace(),
    );

  const changeCampaign = (hubId, id, change) =>
    store.change(hubId, (hub) => ({
      campaigns: hub.campaigns.map((c) =>
        c.id === id ? { ...c, ...change } : c,
      ),
    }));

  const decideBudget = async ({ id, status, actorId }) => {
    const hub = await store.findWith("campaigns", id);
    const campaign = hub?.campaigns.find(
      (c) => c.pendingChange?.escalationId === id,
    );
    if (!campaign) return { error: "This campaign is not in HQ any more" };
    const { dailyBudgetUsd, from } = campaign.pendingChange;
    await changeCampaign(hub.id, campaign.id, { pendingChange: null });
    if (status === "denied") return null;
    // Somebody agreed to "from 100 to 120", not to whatever 120 means by now.
    if (campaign.dailyBudgetUsd !== from)
      throw new MarketingError(
        `The budget of ${campaign.name} changed since this was asked. Nothing was done.`,
      );
    try {
      await accounts.changeCampaign(
        hub,
        campaign.id,
        { dailyBudget: dailyBudgetUsd },
        actorId,
      );
    } catch (err) {
      const changeError = err.statusCode
        ? err.message
        : "The ad network could not be reached";
      await changeCampaign(hub.id, campaign.id, { changeError });
      throw new MarketingError(changeError);
    }
    return {
      done: `Daily budget set to ${money(dailyBudgetUsd, hub.currency)}`,
    };
  };

  const decidePayout = async ({ id, status, actorId }) => {
    const hub = await store.findWith("partners", id);
    const partner = hub?.partners.find(
      (p) => p.pendingPayout?.escalationId === id,
    );
    if (!partner) return { error: "This partner is not in HQ any more" };
    if (status === "denied") {
      await payouts.cancel(hub.id, partner.id);
      return null;
    }
    return payouts.approved(hub, partner, actorId);
  };

  const decisions = {
    [BUDGET_TOOL]: decideBudget,
    [PAYOUT_TOOL]: decidePayout,
  };
  orgGovernance.onDecision(async (decision) => {
    const decide = decisions[decision.toolName];
    if (!decide) return null;
    try {
      return await decide(decision);
    } catch (err) {
      if (!err.statusCode) console.error("[marketing]", err);
      // The screen that approved it shows this. Otherwise it would look done.
      return {
        error: err.statusCode
          ? err.message
          : "HQ could not do that. Look at it in Marketing.",
      };
    } finally {
      broadcast("marketing_changed", {});
    }
  });

  return {
    /** Runs the rules of a hub, and asks about the budgets they want to raise. */
    async runRules(hubId) {
      const before = await store.get(hubId);
      const { campaigns: last30 } = await numbers.of(before, 30);
      let outcome;
      const hub = await store.change(hubId, (now) => {
        outcome = applyRules(now, last30);
        const { creatives, rules, ruleRuns, run, raises } = outcome;
        const asked = new Set(raises.map((r) => r.campaignId));
        return {
          creatives,
          rules,
          ruleRuns,
          // Noted here already, so that two runs at the same time do not both ask.
          campaigns: now.campaigns.map((c) =>
            asked.has(c.id) ? { ...c, budgetAskedAt: run.at } : c,
          ),
        };
      });
      for (const { campaignId, dailyBudget, ruleName } of outcome.raises) {
        const campaign = hub.campaigns.find((c) => c.id === campaignId);
        const from = campaign.dailyBudgetUsd;
        const n = last30[campaignId];
        const item = await ask({
          originAgentId: "ads-optimizer",
          kind: "Ad budget",
          toolName: BUDGET_TOOL,
          appName: hub.name,
          title: `Raise the daily budget of ${campaign.name} from ${money(from, hub.currency)} to ${money(dailyBudget, hub.currency)}`,
          meta: `Rule "${ruleName}": in 30 days it cost ${money(n.spend, hub.currency)} and brought in ${money(n.revenue, hub.currency)} (${n.roas}x)`,
        });
        await changeCampaign(hubId, campaignId, {
          pendingChange: {
            escalationId: item.id,
            dailyBudgetUsd: dailyBudget,
            from,
          },
        });
      }
      tell(hubId);
      return outcome.run;
    },

    /** Asks to pay a partner all that they are owed now. */
    async askForPayout(hub, partnerId) {
      if (hub.sample)
        throw new MarketingError("These partners are samples. Nobody is paid.");
      const partner = (await payments.withEarnings(hub)).find(
        (p) => p.id === partnerId,
      );
      if (!partner) throw new MarketingError("Partner not found", 404);
      if (partner.pendingPayout)
        throw new MarketingError("A payout to them is already on its way", 409);
      const amount = partner.unpaidCommissionUsd;
      if (!(amount > 0)) throw new MarketingError("They are owed nothing yet");
      const how = await payouts.how(hub, partner);
      await payouts.begin(hub.id, partnerId, {
        amountUsd: amount,
        destination: how.destination,
      });
      try {
        const item = await ask({
          originAgentId: "finance",
          kind: "Partner payout",
          toolName: PAYOUT_TOOL,
          appName: hub.name,
          title: `Pay ${partner.name} ${money(amount, hub.currency)}`,
          meta: `${partner.conversions} ${partner.conversions === 1 ? "payment" : "payments"} of ${money(partner.revenueUsd, hub.currency)} came through them. ${how.text}`,
        });
        await payouts.note(hub.id, partnerId, { escalationId: item.id });
      } catch (err) {
        await payouts.cancel(hub.id, partnerId);
        throw err;
      }
      tell(hub.id);
    },
  };
}
