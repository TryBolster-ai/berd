import crypto from "node:crypto";
import { inspectSwipeUrl, syncHubAccounts } from "./connectors.mjs";
import { evaluateHubRules } from "./routes.mjs";
import { canSeeMarketingHub, summarizeHub } from "./store.mjs";

/**
 * MCP tools exposed to `@marketing`, `@ads-optimizer`, and external MCP clients
 * so agents can inspect live Hook/Hold/ROAS metrics, sync connected ad networks,
 * import competitor ads by URL, brief new creative cuts, and run optimization rules.
 */
export function createMarketingAgentTools({ store, vault }) {
  async function resolveHub(hubId, userId) {
    const visible = await store.listFor(userId || "sarah");
    if (!hubId) return visible[0] ?? null;
    const key = String(hubId).trim();
    const hit =
      visible.find((h) => h.id === key) ??
      visible.find((h) => h.name.toLowerCase() === key.toLowerCase());
    if (!hit || !canSeeMarketingHub(hit, userId || "sarah")) return null;
    return hit;
  }

  return [
    {
      name: "marketing_list_hubs",
      description:
        "List all Marketing & Ad Factory hubs (spend, attributed revenue, blended ROAS, connected ad networks) accessible to the caller.",
      inputSchema: { type: "object", properties: {} },
      async run(_args = {}, ctx = {}) {
        const hubs = await store.listFor(ctx.userId || "sarah");
        return { hubs: hubs.map(summarizeHub) };
      },
    },
    {
      name: "marketing_get_performance",
      description:
        "Get blended multi-channel performance (Meta, Google, Bing, X, TikTok, YouTube), Hook Rate, Hold Rate, and creative diagnostics for a Marketing hub.",
      inputSchema: {
        type: "object",
        properties: {
          hubId: {
            type: "string",
            description: "Marketing hub id or name (defaults to primary hub).",
          },
        },
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Marketing hub not found" };
        return {
          summary: summarizeHub(hub),
          accounts: hub.accounts,
          campaigns: hub.campaigns,
          creatives: hub.creatives.map((c) => ({
            id: c.id,
            code: c.code,
            title: c.title,
            stage: c.stage,
            format: c.format,
            platforms: c.platforms,
            metrics: c.metrics,
          })),
        };
      },
    },
    {
      name: "marketing_create_creative",
      description:
        "Create a new ad/video creative brief in the Marketing Creative Factory with modular hook variants and shot list.",
      inputSchema: {
        type: "object",
        properties: {
          hubId: { type: "string" },
          title: { type: "string" },
          format: { type: "string" },
          angle: { type: "string" },
          productionMode: { type: "string", enum: ["ugc", "ai"] },
          platforms: { type: "array", items: { type: "string" } },
          hooks: { type: "array", items: { type: "object" } },
        },
        required: ["title"],
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Marketing hub not found" };
        const now = new Date().toISOString();
        const creative = {
          id: `cr-${crypto.randomBytes(5).toString("hex")}`,
          code: `AD-${130 + hub.creatives.length}`,
          title: String(args.title || "New ad creative"),
          stage: String(args.stage || "brief"),
          format: String(args.format || "UGC Video"),
          productionMode: args.productionMode === "ai" ? "ai" : "ugc",
          angle: String(args.angle || ""),
          owner: String(args.owner || "@marketing"),
          creator: String(args.creator || "Unassigned"),
          ratios: Array.isArray(args.ratios) ? args.ratios : ["9:16", "4:5"],
          platforms: Array.isArray(args.platforms)
            ? args.platforms
            : ["meta", "tiktok"],
          parentId: args.parentId || null,
          iterationNote: String(args.iterationNote || "Drafted by agent"),
          landingUrl: String(args.landingUrl || `https://${hub.domain}/demo`),
          cta: String(args.cta || "Book walkthrough"),
          hooks: Array.isArray(args.hooks) ? args.hooks : [],
          shots: Array.isArray(args.shots) ? args.shots : [],
          metrics: {
            spendUsd: 0,
            revenueUsd: 0,
            roas: 0,
            cpaUsd: 0,
            ctr: 0,
            hookRate: 0,
            holdRate: 0,
            frequency: 0,
            conversions: 0,
          },
          updatedAt: now,
        };
        await store.save(hub.id, { creatives: [creative, ...hub.creatives] });
        return { ok: true, creative };
      },
    },
    {
      name: "marketing_evaluate_rules",
      description:
        "Run all active cross-channel optimization rules (kill bleeders, scale winners, spawn fatigue/hidden-gem hook iterations) on a Marketing hub.",
      inputSchema: {
        type: "object",
        properties: {
          hubId: { type: "string" },
        },
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Marketing hub not found" };
        const evaluated = evaluateHubRules(hub);
        await store.save(hub.id, {
          creatives: evaluated.creatives,
          campaigns: evaluated.campaigns,
          rules: evaluated.rules,
          ruleRuns: evaluated.ruleRuns,
        });
        return { ok: true, run: evaluated.runRecord };
      },
    },
    {
      name: "marketing_sync_accounts",
      description:
        "Sync connected ad networks (Meta, Google, Bing, X, TikTok, YouTube, LinkedIn) to refresh live spend, conversions, and CAPI Event Match Quality.",
      inputSchema: {
        type: "object",
        properties: {
          hubId: { type: "string" },
          accountId: { type: "string" },
        },
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Marketing hub not found" };
        const synced = await syncHubAccounts(
          hub,
          vault,
          args.accountId || null,
        );
        await store.save(hub.id, {
          accounts: synced.accounts,
          campaigns: synced.campaigns,
        });
        return { ok: true, synced: synced.synced };
      },
    },
    {
      name: "marketing_import_swipe_url",
      description:
        "Import a competitor ad from Meta Ad Library, TikTok Creative Center, YouTube, or X URL directly into the hub's Swipe File.",
      inputSchema: {
        type: "object",
        properties: {
          hubId: { type: "string" },
          url: { type: "string" },
        },
        required: ["url"],
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Marketing hub not found" };
        const inspected = await inspectSwipeUrl(String(args.url || ""));
        if (!inspected.ok) return { error: inspected.error };
        const swipe = {
          id: `sw-${crypto.randomBytes(4).toString("hex")}`,
          brand: inspected.brand,
          platform: inspected.platform,
          format: "Video",
          hookText: inspected.hookText,
          angle: inspected.angle,
          daysRunning: 14,
          url: inspected.url,
          thumbnail: inspected.thumbnail,
          notes: "Imported via URL inspector",
          tags: [inspected.platform, "imported"],
          savedAt: new Date().toISOString(),
        };
        await store.save(hub.id, { swipes: [swipe, ...(hub.swipes || [])] });
        return { ok: true, swipe };
      },
    },
  ];
}
