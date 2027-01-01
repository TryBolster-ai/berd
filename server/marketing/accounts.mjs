import { NO_METRICS, showsCode } from "./creatives.mjs";
import { addDays, today } from "./days.mjs";
import { MarketingError } from "./errors.mjs";
import { newId } from "./ids.mjs";
import { NETWORKS, networkFor } from "./networks/index.mjs";
import { isSample, withoutSamples } from "./samples.mjs";

/** The longest time the screens show, and the same again to compare it with. */
const FIRST_DAYS = 180;
/** Networks count a sale up to four weeks after the click, so these days still change. */
const AGAIN_DAYS = 35;
const RECENT_DAYS = 30;
const ROWS_AT_ONCE = 400;

const cents = (n) => Math.round(n * 100) / 100;
const percent = (part, whole) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

/** How a cut did, over all ads that show it. Sales are what the ad network says, because
    only it knows which of its ads somebody saw. */
function metricsOf(ads) {
  const sum = (key) => ads.reduce((n, ad) => n + (ad[key] ?? 0), 0);
  const spend = sum("spendUsd");
  const impressions = sum("impressions");
  const conversions = sum("conversions");
  const views = sum("views3s");
  return {
    spendUsd: cents(spend),
    revenueUsd: cents(sum("valueUsd")),
    roas: spend > 0 ? cents(sum("valueUsd") / spend) : 0,
    cpaUsd: conversions > 0 ? cents(spend / conversions) : 0,
    ctr: impressions > 0 ? cents((sum("clicks") / impressions) * 100) : 0,
    hookRate: percent(views, impressions),
    holdRate: percent(sum("viewsHalf"), views),
    frequency:
      impressions > 0
        ? cents(
            ads.reduce((n, ad) => n + ad.frequency * ad.impressions, 0) /
              impressions,
          )
        : 0,
    conversions,
  };
}

/** The cuts with the numbers of their ads. One that costs money is live, whatever stage
    somebody left it in. */
function withMetrics(creatives, campaigns) {
  const ads = campaigns.flatMap((c) =>
    c.accountId ? c.adSets.flatMap((set) => set.ads) : [],
  );
  return creatives.map((c) => {
    const own = ads.filter((ad) => showsCode(ad.name, c.code));
    const metrics = own.length ? metricsOf(own) : NO_METRICS;
    const isMaking = !["live", "winner", "killed"].includes(c.stage);
    return {
      ...c,
      metrics,
      stage: isMaking && metrics.spendUsd > 0 ? "live" : c.stage,
    };
  });
}

/** Ads under their ad sets, as the screens show them. */
function adSetsOf(ads) {
  const sets = new Map();
  for (const { adSet, ...ad } of ads) {
    const set = sets.get(adSet.externalId) ?? {
      id: adSet.externalId,
      name: adSet.name,
      spendUsd: 0,
      valueUsd: 0,
      ads: [],
    };
    set.spendUsd = cents(set.spendUsd + ad.spend);
    set.valueUsd = cents(set.valueUsd + ad.value);
    set.ads.push({
      id: ad.externalId,
      name: ad.name,
      spendUsd: cents(ad.spend),
      valueUsd: cents(ad.value),
      impressions: ad.impressions,
      clicks: ad.clicks,
      conversions: ad.conversions,
      frequency: ad.frequency,
      views3s: ad.views3s,
      viewsHalf: ad.viewsHalf,
    });
    sets.set(adSet.externalId, set);
  }
  return [...sets.values()].sort((a, b) => b.spendUsd - a.spendUsd);
}

/**
 * The campaigns of a hub after an account was read. What HQ knows besides the network
 * stays. A campaign that somebody planned here becomes the real one with the same name.
 */
function mergeCampaigns(hub, account, { campaigns, days, ads }) {
  const adsOf = Map.groupBy(ads, (ad) => ad.campaignId);
  // A deleted campaign is not in the list any more, but its money was spent.
  const listed = new Set(campaigns.map((c) => c.externalId));
  const ended = new Map();
  for (const d of days)
    if (!listed.has(d.campaignId))
      ended.set(d.campaignId, {
        externalId: d.campaignId,
        platform: d.platform,
        name: d.name,
        objective: "",
        status: "ended",
        dailyBudget: null,
      });

  const isOfAccount = (c) => c.accountId === account.accountId;
  const known = new Map(
    hub.campaigns.filter(isOfAccount).map((c) => [c.externalId, c]),
  );
  const plans = new Map(
    hub.campaigns
      .filter((c) => !c.accountId)
      .map((c) => [`${c.platform} ${c.name.trim().toLowerCase()}`, c]),
  );
  const found = [...campaigns, ...ended.values()].map(
    ({ dailyBudget, ...c }) => {
      const key = `${c.platform} ${c.name.trim().toLowerCase()}`;
      const plan = known.has(c.externalId) ? undefined : plans.get(key);
      if (plan) plans.delete(key);
      const before = known.get(c.externalId) ?? plan;
      known.delete(c.externalId);
      return {
        creativeIds: [],
        ...before,
        ...c,
        id: before?.id ?? newId("cmp"),
        accountId: account.accountId,
        dailyBudgetUsd: dailyBudget,
        adSets: adSetsOf(adsOf.get(c.externalId) ?? []),
      };
    },
  );
  return [
    ...found,
    // Ended before the days that were read this time.
    ...[...known.values()].map((c) => ({ ...c, status: "ended", adSets: [] })),
    ...plans.values(),
    ...hub.campaigns.filter((c) => c.accountId && !isOfAccount(c)),
  ];
}

/**
 * The ad accounts of a hub: linking them to an app that is connected in HQ, reading what
 * they spent, and changing their campaigns. The key stays in the vault of HQ, and a hub
 * only says which connection it uses.
 */
export function createAccounts({ db, store, connections, broadcast }) {
  const tell = (hubId) => broadcast("marketing_changed", { hubId });
  const requestFor = async (connectionId, actorId) =>
    connections.requester(await connections.get(connectionId), actorId);
  const networkOf = (account) =>
    NETWORKS.find((n) => n.connectorId === account.network);

  const saveDays = (hubId, accountId, from, rows) =>
    db.transaction(async (tx) => {
      await tx.exec(
        "DELETE FROM hq_marketing_days WHERE hub_id = ? AND account_id = ? AND day >= ?",
        [hubId, accountId, from],
      );
      for (let i = 0; i < rows.length; i += ROWS_AT_ONCE) {
        const some = rows.slice(i, i + ROWS_AT_ONCE);
        await tx.exec(
          `INSERT INTO hq_marketing_days
             (hub_id, account_id, campaign_id, day, spend, impressions, clicks, conversions, value)
           VALUES ${some.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}
           ON CONFLICT (hub_id, account_id, campaign_id, day) DO NOTHING`,
          some.flatMap((d) => [
            hubId,
            accountId,
            d.campaignId,
            d.day,
            d.spend,
            d.impressions,
            d.clicks,
            d.conversions,
            d.value,
          ]),
        );
      }
    });

  const noteOnAccount = (hubId, accountId, note) =>
    store.change(hubId, (hub) => ({
      accounts: hub.accounts.map((a) =>
        a.accountId === accountId ? { ...a, ...note } : a,
      ),
    }));

  const syncOne = async (hub, account, actorId) => {
    const to = today(account.timeZone);
    const from = addDays(
      to,
      1 - (account.lastSyncAt ? AGAIN_DAYS : FIRST_DAYS),
    );
    const read = await networkOf(account).read(
      await requestFor(account.connectionId, actorId),
      account,
      { from, to, recent: addDays(to, 1 - RECENT_DAYS) },
    );
    await saveDays(hub.id, account.accountId, from, read.days);
    await store.change(hub.id, (now) => {
      // Somebody may have unlinked it while the network was answering.
      if (!now.accounts.some((a) => a.accountId === account.accountId))
        return null;
      const campaigns = mergeCampaigns(now, account, read);
      return {
        campaigns,
        creatives: withMetrics(now.creatives, campaigns),
        accounts: now.accounts.map((a) =>
          a.accountId === account.accountId
            ? { ...a, lastSyncAt: new Date().toISOString(), syncError: null }
            : a,
        ),
      };
    });
  };

  return {
    /** The ad accounts that a connection can see, to choose one from. */
    async available(connectionId, actorId) {
      const { connectorId } = await connections.get(connectionId);
      const network = NETWORKS.find((n) => n.connectorId === connectorId);
      if (!network) throw new MarketingError("That app has no ad accounts");
      return network.listAccounts(await requestFor(connectionId, actorId));
    },

    /** Links an account, and throws the sample data out when it is the first one. The
        caller reads its numbers right after. */
    async link(hub, { connectionId, accountId }, actorId) {
      const { connectorId } = await connections.get(connectionId);
      const found = (await this.available(connectionId, actorId)).find(
        (a) => a.accountId === accountId,
      );
      if (!found)
        throw new MarketingError("That app cannot see this ad account");
      const linked = await store.change(hub.id, (now) => {
        const base = isSample(now) ? withoutSamples(now) : {};
        const accounts = base.accounts ?? now.accounts;
        // What ads cost in euros and bring in in dollars cannot be compared.
        const other = accounts.find((a) => a.currency !== found.currency);
        if (other)
          throw new MarketingError(
            `This hub counts in ${other.currency}, and that account in ${found.currency}. Make another hub for it.`,
          );
        return {
          ...base,
          accounts: [
            ...accounts.filter((a) => a.accountId !== accountId),
            {
              ...found,
              id: newId("acc"),
              network: connectorId,
              connectionId,
              pixelId: "",
              sendPurchases: false,
              lastSyncAt: null,
              syncError: null,
            },
          ],
        };
      });
      tell(hub.id);
      return linked.accounts.find((a) => a.accountId === accountId);
    },

    /** Whether payments from its ads are sent back to the network, and to which pixel. */
    async change(hub, id, { pixelId, sendPurchases }) {
      const account = hub.accounts.find((a) => a.id === id);
      if (!account) throw new MarketingError("Ad account not found", 404);
      if (!networkOf(account)?.sendPurchase)
        throw new MarketingError("HQ can send payments only to Meta so far");
      const pixel = String(pixelId ?? account.pixelId).trim();
      if (pixel && !/^\d{5,25}$/.test(pixel))
        throw new MarketingError("The id of a pixel has only digits");
      const isOn = sendPurchases ?? account.sendPurchases;
      if (isOn && !pixel) throw new MarketingError("Enter the id of the pixel");
      await noteOnAccount(hub.id, account.accountId, {
        pixelId: pixel,
        sendPurchases: Boolean(isOn),
        sendError: null,
      });
      tell(hub.id);
    },

    /** Its campaigns and numbers go with it. Nothing changes in the ad network. */
    async unlink(hub, id) {
      const account = hub.accounts.find((a) => a.id === id);
      if (!account) throw new MarketingError("Ad account not found", 404);
      await store.change(hub.id, (now) => {
        const campaigns = now.campaigns.filter(
          (c) => c.accountId !== account.accountId,
        );
        return {
          accounts: now.accounts.filter((a) => a.id !== id),
          campaigns,
          creatives: withMetrics(now.creatives, campaigns),
        };
      });
      await db.exec(
        "DELETE FROM hq_marketing_days WHERE hub_id = ? AND account_id = ?",
        [hub.id, account.accountId],
      );
      tell(hub.id);
    },

    /** Reads what changed in every linked account. One that does not answer does not stop
        the others, and says so at its name until it does. */
    async sync(hub, actorId) {
      if (hub.sample) return;
      for (const account of hub.accounts) {
        try {
          await syncOne(hub, account, actorId);
        } catch (err) {
          console.error(`[marketing] ${account.network}:`, err.message);
          await noteOnAccount(hub.id, account.accountId, {
            syncError: err.statusCode
              ? err.message
              : "HQ could not read this account. It tries again by itself.",
          });
        }
      }
      tell(hub.id);
    },

    /**
     * Pauses a campaign, starts it again or changes its daily budget, in the ad network
     * first. HQ shows the change only when the network took it: these buttons used to
     * change only what HQ showed, and the ads went on costing money.
     */
    async changeCampaign(hub, campaignId, { status, dailyBudget }, actorId) {
      const campaign = hub.campaigns.find((c) => c.id === campaignId);
      if (!campaign) throw new MarketingError("Campaign not found", 404);
      if (campaign.status === "ended")
        throw new MarketingError("This campaign has ended");
      if (status && !["active", "paused"].includes(status))
        throw new MarketingError("A campaign can be active or paused");
      if (status && campaign.status === "planned")
        throw new MarketingError(
          "This is only a plan. Create it in the ad network, and HQ finds it by its name.",
        );
      if (
        dailyBudget !== undefined &&
        !(Number.isFinite(dailyBudget) && dailyBudget >= 1)
      )
        throw new MarketingError("Enter a daily budget of at least 1");
      if (campaign.accountId) {
        const account = hub.accounts.find(
          (a) => a.accountId === campaign.accountId,
        );
        const network = account && networkFor(campaign.platform);
        if (!network) throw new MarketingError("Its ad account is not linked");
        await network.change(
          await requestFor(account.connectionId, actorId),
          account,
          campaign,
          { status, dailyBudget },
        );
      }
      await store.change(hub.id, (now) => ({
        campaigns: now.campaigns.map((c) =>
          c.id === campaignId
            ? {
                ...c,
                ...(status && { status }),
                ...(dailyBudget && { dailyBudgetUsd: dailyBudget }),
                changeError: null,
              }
            : c,
        ),
      }));
      tell(hub.id);
    },

    /** Tells the network that an ad led to a payment, where somebody turned that on. It
        never holds up counting the payment. */
    async tellPurchase(hub, payment, source, at) {
      for (const account of hub.accounts) {
        const network = networkOf(account);
        if (
          !account.sendPurchases ||
          !network?.sendPurchase ||
          !source.clickId ||
          !network.platforms.includes(source.clickSource)
        )
          continue;
        try {
          await network.sendPurchase(
            await requestFor(account.connectionId, "system"),
            account,
            {
              id: payment.id,
              at,
              amount: payment.amount,
              currency: payment.currency,
              email: payment.email,
              clickId: source.clickId,
              clickedAt: source.clickedAt ?? at,
              url: source.url || `https://${hub.domain}/`,
            },
          );
          if (account.sendError)
            await noteOnAccount(hub.id, account.accountId, { sendError: null });
        } catch (err) {
          console.error(`[marketing] ${account.network}:`, err.message);
          await noteOnAccount(hub.id, account.accountId, {
            sendError: err.statusCode
              ? err.message
              : "HQ could not send a payment to it",
          });
        }
      }
    },
  };
}
