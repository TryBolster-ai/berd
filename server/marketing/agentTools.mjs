import { newCreative, readCreative } from "./creatives.mjs";
import { canSee, summaryOf } from "./store.mjs";
import { swipeFromUrl } from "./swipes.mjs";

const HUB = {
  hubId: {
    type: "string",
    description: "Id or name of the hub. The first one without it.",
  },
};

/**
 * What agents can do in Marketing, for the person they work for: see numbers, write briefs
 * and save ads of others. They cannot change a campaign or its budget. Running the rules
 * asks somebody about that, and is for who manages the hub.
 */
export function createAgentTools({
  store,
  numbers,
  accounts,
  approvals,
  broadcast,
  may,
}) {
  const hubFor = async ({ hubId }, { userId } = {}) => {
    const hubs = await store.listFor(userId);
    const key = String(hubId ?? "")
      .trim()
      .toLowerCase();
    return key
      ? hubs.find((h) => h.id === key || h.name.toLowerCase() === key)
      : hubs[0];
  };
  /** A tool about one hub. What goes wrong is told in words, for the agent to pass on. */
  const aboutHub = (name, description, properties, run, required) => ({
    name,
    description,
    inputSchema: {
      type: "object",
      properties: { ...HUB, ...properties },
      ...(required && { required }),
    },
    async run(args = {}, ctx = {}) {
      const hub = await hubFor(args, ctx);
      if (!canSee(hub, ctx.userId)) return { error: "Marketing hub not found" };
      try {
        const result = await run(hub, args, ctx);
        return hub.sample
          ? { ...result, note: "This hub has sample data. None of it is real." }
          : result;
      } catch (err) {
        if (!err.statusCode) throw err;
        return { error: err.message };
      }
    },
  });
  const change = async (hub, patchOf) => {
    await store.change(hub.id, patchOf);
    broadcast("marketing_changed", { hubId: hub.id });
  };

  return [
    {
      name: "marketing_list_hubs",
      description: "List the marketing hubs that the person can see.",
      inputSchema: { type: "object", properties: {} },
      run: async (_args, ctx = {}) => ({
        hubs: (await store.listFor(ctx.userId)).map(summaryOf),
      }),
    },
    aboutHub(
      "marketing_get_performance",
      "What the ads of a hub cost and brought in over the last days, by network and campaign, and how each ad did. `revenue` and `roas` are what HQ counted from payments, `value` and `networkRoas` what the ad network says.",
      { days: { type: "number", enum: [7, 14, 30, 90] } },
      async (hub, { days }) => {
        const n = await numbers.of(hub, [7, 14, 90].includes(days) ? days : 30);
        return {
          hub: summaryOf(hub),
          currency: n.currency,
          from: n.from,
          to: n.to,
          total: n.total,
          before: n.before,
          networks: n.platforms,
          campaigns: hub.campaigns.map((c) => ({
            name: c.name,
            platform: c.platform,
            status: c.status,
            dailyBudget: c.dailyBudgetUsd,
            ...n.campaigns[c.id],
          })),
          ads: hub.creatives.map(({ id, code, title, stage, metrics }) => ({
            id,
            code,
            title,
            stage,
            last30Days: metrics,
          })),
        };
      },
    ),
    aboutHub(
      "marketing_create_creative",
      "Write a brief for a new ad, with hooks (label, line, visual, overlay) and a shot list.",
      {
        title: { type: "string" },
        format: { type: "string" },
        angle: { type: "string" },
        cta: { type: "string" },
        landingUrl: { type: "string" },
        platforms: { type: "array", items: { type: "string" } },
        hooks: { type: "array", items: { type: "object" } },
        shots: { type: "array", items: { type: "object" } },
      },
      async (hub, args) => {
        let creative;
        await change(hub, (now) => {
          creative = newCreative(now, {
            iterationNote: "Written by an agent",
            ...readCreative(args),
          });
          return { creatives: [creative, ...now.creatives] };
        });
        return { ok: true, id: creative.id, code: creative.code };
      },
      ["title"],
    ),
    aboutHub(
      "marketing_evaluate_rules",
      "Run the rules of a hub now. They stop losing ads, start new hooks, and ask somebody in Needs you before a budget is raised.",
      {},
      async (hub, _args, { userId }) => {
        if (hub.ownerId !== userId && !(await may(userId, "admin")))
          return {
            error: "Only the owner of this hub or an admin can do that",
          };
        return { ok: true, run: await approvals.runRules(hub.id) };
      },
    ),
    aboutHub(
      "marketing_sync_accounts",
      "Read the newest numbers from the linked ad accounts.",
      {},
      async (hub, _args, { userId }) => {
        await accounts.sync(hub, userId);
        const now = await store.get(hub.id);
        return {
          accounts: now.accounts.map((a) => ({
            name: a.name,
            lastSyncAt: a.lastSyncAt,
            error: a.syncError ?? null,
          })),
        };
      },
    ),
    aboutHub(
      "marketing_import_swipe_url",
      "Save somebody else's ad from its address, such as one in Meta's Ad Library.",
      { url: { type: "string" } },
      async (hub, { url }) => {
        const swipe = await swipeFromUrl(url);
        await change(hub, (now) => ({ swipes: [swipe, ...now.swipes] }));
        return { ok: true, swipe };
      },
      ["url"],
    ),
  ];
}
