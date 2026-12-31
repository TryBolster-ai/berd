import crypto from "node:crypto";
import { generateCreativeMediaAsset } from "./aiGenerator.mjs";
import {
  buildBulkLaunchPlan,
  inspectSwipeUrl,
  pushCampaignToNetwork,
  syncHubAccounts,
} from "./connectors.mjs";
import {
  processMarketingConversion,
  resolveHubS3Override,
} from "./publicRoutes.mjs";
import {
  AD_PLATFORMS,
  canSeeMarketingHub,
  CREATIVE_STAGES,
  summarizeHub,
} from "./store.mjs";
import { parseStripeAttributionEvent } from "./stripe.mjs";

const reply = (status, body) => ({ status, body });

/** Evaluates cross-channel optimization rules against a hub's live campaigns and creatives. */
export function evaluateHubRules(hub) {
  const now = new Date().toISOString();
  const triggers = [];
  let creatives = [...(hub.creatives || [])];
  let campaigns = [...(hub.campaigns || [])];
  const rules = (hub.rules || []).map((rule) => {
    if (!rule.enabled) return rule;
    let fired = 0;

    if (rule.metric === "roas_below") {
      creatives = creatives.map((c) => {
        if (
          c.stage === "live" &&
          Number(c.metrics?.spendUsd || 0) >= Number(rule.minSpendUsd || 300) &&
          Number(c.metrics?.roas || 0) < Number(rule.threshold || 1.5)
        ) {
          fired++;
          triggers.push({
            ruleId: rule.id,
            ruleName: rule.name,
            target: `${c.code} · ${c.title}`,
            action: "Moved to Killed (low ROAS bleeder)",
            at: now,
          });
          return {
            ...c,
            stage: "killed",
            iterationNote: `Auto-killed by rule "${rule.name}" (ROAS ${c.metrics.roas}x)`,
            updatedAt: now,
          };
        }
        return c;
      });
    } else if (rule.metric === "roas_above") {
      campaigns = campaigns.map((cmp) => {
        if (
          cmp.status === "active" &&
          (rule.platforms || []).includes(cmp.platform) &&
          Number(cmp.spendUsd || 0) >= Number(rule.minSpendUsd || 1000) &&
          Number(cmp.attributedRoas || 0) >= Number(rule.threshold || 3.8)
        ) {
          fired++;
          const nextBudget = Math.round(
            Number(cmp.dailyBudgetUsd || 100) * 1.2,
          );
          triggers.push({
            ruleId: rule.id,
            ruleName: rule.name,
            target: cmp.name,
            action: rule.requireApproval
              ? `Recommended scaling daily budget $${cmp.dailyBudgetUsd} → $${nextBudget} (queued for Needs you)`
              : `Scaled daily budget $${cmp.dailyBudgetUsd} → $${nextBudget}`,
            needsApproval: Boolean(rule.requireApproval),
            budgetDeltaUsd: nextBudget - Number(cmp.dailyBudgetUsd || 0),
            at: now,
          });
          return rule.requireApproval
            ? cmp
            : { ...cmp, dailyBudgetUsd: nextBudget };
        }
        return cmp;
      });
    } else if (rule.metric === "frequency_above") {
      for (const c of creatives) {
        if (
          c.stage === "live" &&
          Number(c.metrics?.frequency || 0) >= Number(rule.threshold || 3.2)
        ) {
          const alreadySpawned = creatives.some(
            (other) =>
              other.parentId === c.id &&
              (other.stage === "brief" || other.stage === "script"),
          );
          if (!alreadySpawned) {
            fired++;
            const nextCode = `AD-${130 + creatives.length}`;
            creatives.unshift({
              ...c,
              id: `cr-${crypto.randomBytes(4).toString("hex")}`,
              code: nextCode,
              title: `${c.code} Refresh · Fatigue Hook Swap`,
              stage: "script",
              parentId: c.id,
              iterationNote: `Auto-briefed by "${rule.name}" (Freq ${c.metrics.frequency})`,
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
            });
            triggers.push({
              ruleId: rule.id,
              ruleName: rule.name,
              target: `${c.code} · ${c.title}`,
              action: `Spawned ${nextCode} fatigue refresh brief in Script stage`,
              at: now,
            });
          }
        }
      }
    } else if (rule.metric === "hidden_gem") {
      for (const c of creatives) {
        if (
          c.stage === "live" &&
          Number(c.metrics?.hookRate || 0) > 0 &&
          Number(c.metrics?.hookRate || 0) < 25 &&
          Number(c.metrics?.holdRate || 0) >= Number(rule.threshold || 42)
        ) {
          const alreadySpawned = creatives.some(
            (other) => other.parentId === c.id,
          );
          if (!alreadySpawned) {
            fired++;
            const nextCode = `AD-${130 + creatives.length}`;
            creatives.unshift({
              ...c,
              id: `cr-${crypto.randomBytes(4).toString("hex")}`,
              code: nextCode,
              title: `${c.code} Gem · 3x New Hooks on Winning Body`,
              stage: "script",
              parentId: c.id,
              iterationNote: `Hidden gem detected (${c.metrics.hookRate}% hook / ${c.metrics.holdRate}% hold) — keep body, swap opening 3s`,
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
            });
            triggers.push({
              ruleId: rule.id,
              ruleName: rule.name,
              target: `${c.code} · ${c.title}`,
              action: `Spawned ${nextCode} hook-swap brief for high-hold hidden gem`,
              at: now,
            });
          }
        }
      }
    }

    return fired > 0
      ? {
          ...rule,
          lastTriggeredAt: now,
          triggerCount: Number(rule.triggerCount || 0) + fired,
        }
      : rule;
  });

  const runRecord = {
    id: `run-${crypto.randomBytes(4).toString("hex")}`,
    at: now,
    triggered: triggers.length,
    actions: triggers,
  };
  const ruleRuns = [runRecord, ...(hub.ruleRuns || [])].slice(0, 20);
  return { creatives, campaigns, rules, ruleRuns, runRecord, triggers };
}

export function createMarketingRoutes({
  adapter,
  store,
  vault,
  oauth,
  readBody,
  orgGovernance,
  broadcast,
  mediaStorage,
}) {
  const notify = (hubId) => broadcast?.("marketing_changed", { hubId });
  const loadWorkspace = async () => {
    const users = await adapter.queryAll(
      "SELECT id, name, handle, reports_to FROM users",
    );
    const agents = await adapter.queryAll(
      "SELECT id, name, handle, reports_to FROM agents",
    );
    return {
      people: users.map((u) => ({
        id: u.id,
        name: u.name,
        handle: u.handle,
        reportsTo: u.reports_to ?? null,
      })),
      agents: agents.map((a) => ({
        id: a.id,
        name: a.name,
        handle: a.handle,
        reportsTo: a.reports_to ?? null,
      })),
    };
  };

  return async function handleMarketingRoute({ req, pathname, auth }) {
    if (!pathname.startsWith("/api/v1/marketing")) return null;
    const personId = auth?.userId || "sarah";
    const sub = pathname.slice("/api/v1/marketing".length);

    // GET /api/v1/marketing
    if (req.method === "GET" && (sub === "" || sub === "/")) {
      const hubs = await store.listFor(personId);
      return reply(200, { hubs: hubs.map(summarizeHub) });
    }

    // POST /api/v1/marketing
    if (req.method === "POST" && (sub === "" || sub === "/")) {
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      if (!name) return reply(400, { error: "Marketing hub name is required" });
      const created = await store.create({
        name,
        domain: String(body.domain || "bolsterbuilt.com").trim(),
        productId: body.productId || null,
        monthlyBudgetUsd: Number(body.monthlyBudgetUsd) || 25000,
        targetRoas: Number(body.targetRoas) || 3.2,
        targetCacUsd: Number(body.targetCacUsd) || 140,
        autoScaleLimitUsd: Number(body.autoScaleLimitUsd) || 500,
        ownerId: personId,
        visibility: body.visibility === "private" ? "private" : "company",
        withStarterData: body.withStarterData !== false,
      });
      notify(created.id);
      return reply(201, { hub: created, summary: summarizeHub(created) });
    }

    const match = sub.match(/^\/([^/]+)(?:\/(.*))?$/);
    if (!match) return null;
    const hubId = decodeURIComponent(match[1]);
    const tail = match[2] || "";
    const hub = await store.get(hubId);
    if (!hub || !canSeeMarketingHub(hub, personId)) {
      return reply(404, { error: "Marketing hub not found" });
    }

    // GET /api/v1/marketing/:id
    if (req.method === "GET" && !tail) {
      return reply(200, { hub, summary: summarizeHub(hub) });
    }

    // PATCH /api/v1/marketing/:id
    if (req.method === "PATCH" && !tail) {
      const body = await readBody(req);
      const patch = {};
      for (const k of [
        "name",
        "domain",
        "productId",
        "status",
        "monthlyBudgetUsd",
        "targetRoas",
        "targetCacUsd",
        "autoScaleLimitUsd",
        "visibility",
        "commissionConfig",
      ]) {
        if (body[k] !== undefined) patch[k] = body[k];
      }
      const updated = await store.save(hubId, patch);
      notify(hubId);
      return reply(200, { hub: updated, summary: summarizeHub(updated) });
    }

    // DELETE /api/v1/marketing/:id
    if (req.method === "DELETE" && !tail) {
      await store.remove(hubId);
      notify(hubId);
      return reply(200, { ok: true });
    }

    // POST /api/v1/marketing/:id/accounts (connect or update an ad platform account via Vault)
    if (req.method === "POST" && tail === "accounts") {
      const body = await readBody(req);
      const platform = String(body.platform || "").toLowerCase();
      if (!AD_PLATFORMS.includes(platform)) {
        return reply(400, { error: `Unsupported ad platform: ${platform}` });
      }
      if (body.accessToken && vault) {
        await vault.setSecret({
          handle: `vault://marketing/${hubId}/${platform}`,
          provider: platform,
          value: JSON.stringify({
            accessToken: String(body.accessToken),
            accountId: String(body.accountId || ""),
            pixelId: String(body.pixelId || ""),
          }),
          updatedBy: personId,
        });
      }
      const now = new Date().toISOString();
      const existing = (hub.accounts || []).find(
        (a) => a.platform === platform,
      );
      const nextAccount = {
        id: existing?.id || `acc-${platform}`,
        platform,
        name:
          String(body.name || "").trim() ||
          existing?.name ||
          `${platform.toUpperCase()} Ads`,
        accountId:
          body.accountId !== undefined
            ? String(body.accountId)
            : existing?.accountId || "",
        status: body.status === "disconnected" ? "disconnected" : "connected",
        capiEnabled:
          body.capiEnabled !== undefined
            ? Boolean(body.capiEnabled)
            : Boolean(existing?.capiEnabled),
        pixelId:
          body.pixelId !== undefined
            ? String(body.pixelId)
            : existing?.pixelId || "",
        monthlySpend: existing?.monthlySpend ?? 0,
        lastSyncAt: body.status === "disconnected" ? null : now,
      };
      const accounts = existing
        ? hub.accounts.map((a) => (a.platform === platform ? nextAccount : a))
        : [...hub.accounts, nextAccount];
      const updated = await store.save(hubId, { accounts });
      notify(hubId);
      return reply(200, { hub: updated, account: nextAccount });
    }

    // POST /api/v1/marketing/:id/creatives
    if (req.method === "POST" && tail === "creatives") {
      const body = await readBody(req);
      const title = String(body.title || "").trim();
      if (!title) return reply(400, { error: "Creative title is required" });
      const now = new Date().toISOString();
      const creative = {
        id: `cr-${crypto.randomBytes(5).toString("hex")}`,
        code: `AD-${130 + (hub.creatives?.length || 0)}`,
        title,
        stage: CREATIVE_STAGES.includes(body.stage) ? body.stage : "brief",
        format: String(body.format || "UGC Video"),
        productionMode: body.productionMode === "ai" ? "ai" : "ugc",
        angle: String(body.angle || ""),
        owner: String(body.owner || "@marketing"),
        creator: String(body.creator || "Unassigned"),
        ratios:
          Array.isArray(body.ratios) && body.ratios.length
            ? body.ratios
            : ["9:16", "4:5"],
        platforms:
          Array.isArray(body.platforms) && body.platforms.length
            ? body.platforms
            : ["meta", "tiktok"],
        parentId: body.parentId || null,
        iterationNote: String(body.iterationNote || ""),
        landingUrl: String(body.landingUrl || `https://${hub.domain}/demo`),
        cta: String(body.cta || "Book walkthrough"),
        hooks: Array.isArray(body.hooks) ? body.hooks : [],
        shots: Array.isArray(body.shots) ? body.shots : [],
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
      const updated = await store.save(hubId, {
        creatives: [creative, ...(hub.creatives || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, creative });
    }

    // POST /api/v1/marketing/:id/creatives/bulk (500-ad/mo batch QA, launch, clone, kill)
    if (req.method === "POST" && tail === "creatives/bulk") {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const action = String(body.action || "");
      if (ids.length === 0)
        return reply(400, { error: "Select at least one creative" });
      const idSet = new Set(ids);
      const now = new Date().toISOString();
      const nextStageOf = (s) =>
        s === "brief" || s === "script"
          ? "produce"
          : s === "produce" || s === "edit" || s === "qa"
            ? "live"
            : s === "live"
              ? "winner"
              : s;

      let creatives = [...(hub.creatives || [])];
      let campaigns = [...(hub.campaigns || [])];
      let totalAdsLaunched = 0;

      if (action === "approve") {
        creatives = creatives.map((c) =>
          idSet.has(c.id)
            ? { ...c, stage: nextStageOf(c.stage), updatedAt: now }
            : c,
        );
      } else if (action === "kill") {
        creatives = creatives.map((c) =>
          idSet.has(c.id) ? { ...c, stage: "killed", updatedAt: now } : c,
        );
      } else if (action === "clone_v2") {
        const clones = [];
        for (const c of creatives) {
          if (!idSet.has(c.id)) continue;
          clones.push({
            ...c,
            id: `cr-${crypto.randomBytes(5).toString("hex")}`,
            code: `AD-${130 + creatives.length + clones.length}`,
            title: `${c.code} v2 · Hook Swap`,
            stage: "script",
            parentId: c.id,
            iterationNote: `Batch hook iteration from ${c.code}`,
            media: null,
            comments: [],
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
          });
        }
        creatives = [...clones, ...creatives];
      } else if (action === "bulk_launch") {
        const dailyBudgetUsd = Math.max(25, Number(body.dailyBudgetUsd) || 120);
        const created = [];
        for (const c of creatives) {
          if (!idSet.has(c.id)) continue;
          const plan = buildBulkLaunchPlan(hub, c, {
            platforms: c.platforms,
            ratios: c.ratios,
            dailyBudgetUsd,
          });
          totalAdsLaunched += plan.totalAds;
          created.push(...plan.campaigns);
        }
        creatives = creatives.map((c) =>
          idSet.has(c.id) ? { ...c, stage: "live", updatedAt: now } : c,
        );
        campaigns = [...created, ...campaigns];
      } else {
        return reply(400, { error: "Unknown bulk action" });
      }

      const updated = await store.save(hubId, { creatives, campaigns });
      notify(hubId);
      return reply(200, {
        hub: updated,
        affected: ids.length,
        totalAdsLaunched,
      });
    }

    // PATCH/DELETE /api/v1/marketing/:id/creatives/:cid + iterate/launch
    const crMatch = tail.match(/^creatives\/([^/]+)(?:\/(iterate|launch))?$/);
    if (crMatch) {
      const cid = decodeURIComponent(crMatch[1]);
      const action = crMatch[2] || "";
      const target = (hub.creatives || []).find((c) => c.id === cid);
      if (!target) return reply(404, { error: "Creative not found" });

      if (req.method === "PATCH" && !action) {
        const body = await readBody(req);
        const now = new Date().toISOString();
        const creatives = hub.creatives.map((c) =>
          c.id === cid ? { ...c, ...body, id: cid, updatedAt: now } : c,
        );
        const updated = await store.save(hubId, { creatives });
        notify(hubId);
        return reply(200, { hub: updated });
      }

      if (req.method === "DELETE" && !action) {
        const updated = await store.save(hubId, {
          creatives: hub.creatives.filter((c) => c.id !== cid),
        });
        notify(hubId);
        return reply(200, { hub: updated });
      }

      if (req.method === "POST" && action === "iterate") {
        const body = await readBody(req);
        const mode = String(body.mode || "hook_swap");
        const now = new Date().toISOString();
        const nextCode = `AD-${130 + hub.creatives.length}`;
        const suffix =
          mode === "body_remix"
            ? "Body Remix"
            : mode === "format_adapt"
              ? "Cross-Platform Cut"
              : "Hook Swap v2";
        const child = {
          ...target,
          id: `cr-${crypto.randomBytes(5).toString("hex")}`,
          code: nextCode,
          title: `${target.code} · ${suffix}`,
          stage: "script",
          parentId: target.id,
          iterationNote:
            String(body.note || "").trim() ||
            (mode === "hook_swap"
              ? `Keep ${target.code}'s proven body (${target.metrics?.holdRate || 0}% hold); shoot 3 new opening hooks.`
              : `Iterated from ${target.code}.`),
          hooks: [
            {
              id: `h-${crypto.randomBytes(3).toString("hex")}`,
              label: "New Hook Variant A",
              visual: "High-contrast 1.5s pattern interrupt",
              line: `New opening angle building on ${target.angle || target.title}`,
              overlay: "NEW HOOK TEST",
              hookRate: 0,
            },
            ...(target.hooks || []).slice(0, 2),
          ],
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
        const updated = await store.save(hubId, {
          creatives: [child, ...hub.creatives],
        });
        notify(hubId);
        return reply(201, { hub: updated, creative: child });
      }

      if (req.method === "POST" && action === "launch") {
        const body = await readBody(req);
        const platforms =
          Array.isArray(body.platforms) && body.platforms.length > 0
            ? body.platforms.filter((p) => AD_PLATFORMS.includes(p))
            : target.platforms || ["meta"];
        const dailyBudgetUsd = Math.max(20, Number(body.dailyBudgetUsd) || 120);
        const now = new Date().toISOString();

        const newCampaigns = platforms.map((platform) => ({
          id: `cmp-${crypto.randomBytes(4).toString("hex")}`,
          name: `${platform.toUpperCase()} · ${target.code} ${target.title.slice(0, 34)}`,
          platform,
          objective: "Conversions",
          status: dailyBudgetUsd > hub.autoScaleLimitUsd ? "paused" : "active",
          dailyBudgetUsd,
          spendUsd: 0,
          impressions: 0,
          clicks: 0,
          conversions: 0,
          revenueUsd: 0,
          platformRoas: 0,
          attributedRoas: 0,
          cpaUsd: 0,
          creativeIds: [target.id],
        }));

        const creatives = hub.creatives.map((c) =>
          c.id === cid
            ? {
                ...c,
                stage: "live",
                platforms: Array.from(
                  new Set([...(c.platforms || []), ...platforms]),
                ),
                updatedAt: now,
              }
            : c,
        );
        const updated = await store.save(hubId, {
          creatives,
          campaigns: [...newCampaigns, ...(hub.campaigns || [])],
        });

        let escalation = null;
        if (orgGovernance && dailyBudgetUsd > hub.autoScaleLimitUsd) {
          escalation = await orgGovernance.createEscalation(
            {
              originAgentId: "marketing",
              category: "external",
              kind: "Ad launch",
              scope: `#${hub.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
              toolName: "marketing.launch_campaign",
              appName: platforms.map((p) => p.toUpperCase()).join(" / "),
              title: `Launch ${target.code} (${target.title}) at $${dailyBudgetUsd}/day across ${platforms.join(", ")}`,
              meta: `Exceeds $${hub.autoScaleLimitUsd}/day auto-launch threshold · Campaigns created paused awaiting approval`,
              financial: false,
            },
            await loadWorkspace(),
          );
        }
        notify(hubId);
        return reply(201, {
          hub: updated,
          campaigns: newCampaigns,
          escalation,
        });
      }
    }

    // POST /api/v1/marketing/:id/campaigns (+ bulk + patch)
    if (req.method === "POST" && tail === "campaigns") {
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      const platform = String(body.platform || "meta").toLowerCase();
      if (!name) return reply(400, { error: "Campaign name is required" });
      const cmp = {
        id: `cmp-${crypto.randomBytes(4).toString("hex")}`,
        name,
        platform: AD_PLATFORMS.includes(platform) ? platform : "meta",
        objective: String(body.objective || "Conversions"),
        status: body.status === "paused" ? "paused" : "active",
        dailyBudgetUsd: Math.max(10, Number(body.dailyBudgetUsd) || 100),
        spendUsd: 0,
        impressions: 0,
        clicks: 0,
        conversions: 0,
        revenueUsd: 0,
        platformRoas: 0,
        attributedRoas: 0,
        cpaUsd: 0,
        creativeIds: Array.isArray(body.creativeIds) ? body.creativeIds : [],
      };
      const updated = await store.save(hubId, {
        campaigns: [cmp, ...(hub.campaigns || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, campaign: cmp });
    }

    if (req.method === "POST" && tail === "campaigns/bulk") {
      const body = await readBody(req);
      const ids = new Set(Array.isArray(body.ids) ? body.ids : []);
      const op = String(body.op || "");
      const campaigns = (hub.campaigns || []).map((c) => {
        if (!ids.has(c.id)) return c;
        if (op === "pause") return { ...c, status: "paused" };
        if (op === "enable") return { ...c, status: "active" };
        if (op === "scale_15")
          return {
            ...c,
            dailyBudgetUsd: Math.round(Number(c.dailyBudgetUsd || 100) * 1.15),
          };
        return c;
      });
      const updated = await store.save(hubId, { campaigns });
      notify(hubId);
      return reply(200, { hub: updated });
    }

    const cmpMatch = tail.match(/^campaigns\/([^/]+)$/);
    if (cmpMatch && req.method === "PATCH") {
      const cmpId = decodeURIComponent(cmpMatch[1]);
      const body = await readBody(req);
      const campaigns = (hub.campaigns || []).map((c) =>
        c.id === cmpId ? { ...c, ...body, id: cmpId } : c,
      );
      const updated = await store.save(hubId, { campaigns });
      notify(hubId);
      return reply(200, { hub: updated });
    }

    // Swipes + turn swipe into brief
    if (req.method === "POST" && tail === "swipes") {
      const body = await readBody(req);
      const swipe = {
        id: `sw-${crypto.randomBytes(4).toString("hex")}`,
        brand: String(body.brand || "Competitor").trim(),
        platform: AD_PLATFORMS.includes(body.platform) ? body.platform : "meta",
        format: String(body.format || "UGC Video"),
        daysActive: Math.max(1, Number(body.daysActive) || 14),
        hookText: String(body.hookText || "").trim(),
        angle: String(body.angle || "").trim(),
        landingUrl: String(body.landingUrl || "").trim(),
        notes: String(body.notes || "").trim(),
        savedAt: new Date().toISOString(),
      };
      const updated = await store.save(hubId, {
        swipes: [swipe, ...(hub.swipes || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, swipe });
    }

    const swMatch = tail.match(/^swipes\/([^/]+)(?:\/(to-brief))?$/);
    if (swMatch) {
      const sid = decodeURIComponent(swMatch[1]);
      const action = swMatch[2] || "";
      if (req.method === "DELETE" && !action) {
        const updated = await store.save(hubId, {
          swipes: (hub.swipes || []).filter((s) => s.id !== sid),
        });
        notify(hubId);
        return reply(200, { hub: updated });
      }
      if (req.method === "POST" && action === "to-brief") {
        const sw = (hub.swipes || []).find((s) => s.id === sid);
        if (!sw) return reply(404, { error: "Swipe not found" });
        const now = new Date().toISOString();
        const creative = {
          id: `cr-${crypto.randomBytes(5).toString("hex")}`,
          code: `AD-${130 + (hub.creatives?.length || 0)}`,
          title: `Counter ${sw.brand} · ${sw.angle || sw.format}`,
          stage: "brief",
          format: sw.format || "UGC Video",
          productionMode: "ugc",
          angle:
            sw.angle || `Inspired by ${sw.brand} (${sw.daysActive}d active)`,
          owner: "@marketing",
          creator: "Assign creator",
          ratios: ["9:16", "4:5"],
          platforms: [sw.platform || "meta"],
          parentId: null,
          iterationNote: `Generated from Swipe File (${sw.brand})`,
          landingUrl: `https://${hub.domain}/demo`,
          cta: "Book walkthrough",
          hooks: [
            {
              id: `h-${crypto.randomBytes(3).toString("hex")}`,
              label: "Counter-Hook A",
              visual: `Pattern interrupt inspired by ${sw.brand}`,
              line: sw.hookText || "Lead with sharpest customer outcome in 3s",
              overlay: (sw.angle || "NEW ANGLE").toUpperCase().slice(0, 26),
              hookRate: 0,
            },
          ],
          shots: [
            {
              id: "s-1",
              timecode: "0:00–0:03",
              visual: "Record 3 opening hook takes",
              notes: sw.notes || "",
              done: false,
            },
            {
              id: "s-2",
              timecode: "0:03–0:18",
              visual: "Product proof demo + social proof",
              notes: "",
              done: false,
            },
          ],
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
        const updated = await store.save(hubId, {
          creatives: [creative, ...(hub.creatives || [])],
        });
        notify(hubId);
        return reply(201, { hub: updated, creative });
      }
    }

    // Objections + convert to brief
    if (req.method === "POST" && tail === "objections") {
      const body = await readBody(req);
      const obj = {
        id: `obj-${crypto.randomBytes(4).toString("hex")}`,
        source: String(body.source || "Customer feedback"),
        quote: String(body.quote || "").trim(),
        bucket: String(body.bucket || "Objection"),
        frequency: Number(body.frequency) || 1,
        briefCount: 0,
      };
      if (!obj.quote) return reply(400, { error: "Quote is required" });
      const updated = await store.save(hubId, {
        objections: [obj, ...(hub.objections || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, objection: obj });
    }

    const objMatch = tail.match(/^objections\/([^/]+)\/to-brief$/);
    if (objMatch && req.method === "POST") {
      const oid = decodeURIComponent(objMatch[1]);
      const obj = (hub.objections || []).find((o) => o.id === oid);
      if (!obj) return reply(404, { error: "Objection not found" });
      const now = new Date().toISOString();
      const creative = {
        id: `cr-${crypto.randomBytes(5).toString("hex")}`,
        code: `AD-${130 + (hub.creatives?.length || 0)}`,
        title: `Objection Buster · ${obj.bucket}`,
        stage: "brief",
        format: "UGC Video",
        productionMode: "ugc",
        angle: obj.quote,
        owner: "@marketing",
        creator: "Assign creator",
        ratios: ["9:16", "4:5"],
        platforms: ["meta", "tiktok"],
        parentId: null,
        iterationNote: `Mined from ${obj.source}`,
        landingUrl: `https://${hub.domain}/demo`,
        cta: "See how it works",
        hooks: [
          {
            id: `h-${crypto.randomBytes(3).toString("hex")}`,
            label: "Hook A · Mirror objection",
            visual: "Direct-to-camera reading real customer objection",
            line: `"${obj.quote}" — here's how we solved that in 60 seconds.`,
            overlay: obj.bucket.toUpperCase(),
            hookRate: 0,
          },
        ],
        shots: [
          {
            id: "s-1",
            timecode: "0:00–0:03",
            visual: "Quote customer objection on screen",
            notes: "",
            done: false,
          },
          {
            id: "s-2",
            timecode: "0:03–0:20",
            visual: "Visual proof dismantling objection",
            notes: "",
            done: false,
          },
        ],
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
      const objections = (hub.objections || []).map((o) =>
        o.id === oid ? { ...o, briefCount: Number(o.briefCount || 0) + 1 } : o,
      );
      const updated = await store.save(hubId, {
        creatives: [creative, ...(hub.creatives || [])],
        objections,
      });
      notify(hubId);
      return reply(201, { hub: updated, creative });
    }

    // Partners (Affiliates, Referrals, Creators) + Payout approval routing
    if (req.method === "POST" && tail === "partners") {
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      if (!name) return reply(400, { error: "Partner name is required" });
      const code =
        String(body.code || name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "")
          .slice(0, 18) || `ref${Date.now().toString(36)}`;
      const partner = {
        id: `pt-${crypto.randomBytes(4).toString("hex")}`,
        name,
        email: String(body.email || "").trim(),
        kind: ["affiliate", "creator", "referral", "agency"].includes(body.kind)
          ? body.kind
          : "affiliate",
        tier: String(
          body.tier || `${Number(body.commissionPct || 20)}% recurring`,
        ),
        code,
        commissionPct: Number(body.commissionPct ?? 20),
        clicks: 0,
        signups: 0,
        conversions: 0,
        revenueUsd: 0,
        unpaidCommissionUsd: 0,
        paidCommissionUsd: 0,
        status: "active",
      };
      const updated = await store.save(hubId, {
        partners: [partner, ...(hub.partners || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, partner });
    }

    const ptMatch = tail.match(/^partners\/([^/]+)(?:\/(payout))?$/);
    if (ptMatch) {
      const pid = decodeURIComponent(ptMatch[1]);
      const action = ptMatch[2] || "";
      const partner = (hub.partners || []).find((p) => p.id === pid);
      if (!partner) return reply(404, { error: "Partner not found" });

      if (req.method === "PATCH" && !action) {
        const body = await readBody(req);
        const partners = hub.partners.map((p) =>
          p.id === pid
            ? {
                ...p,
                ...(body.stripeConnectAccountId !== undefined
                  ? {
                      stripeConnectAccountId: String(
                        body.stripeConnectAccountId || "",
                      ).trim(),
                    }
                  : {}),
                ...(body.commissionPct !== undefined
                  ? {
                      commissionPct:
                        Number(body.commissionPct) || p.commissionPct,
                    }
                  : {}),
                ...(body.status ? { status: String(body.status) } : {}),
              }
            : p,
        );
        const updated = await store.save(hubId, { partners });
        notify(hubId);
        return reply(200, { hub: updated });
      }

      if (req.method === "POST" && action === "payout") {
        const amount = Number(partner.unpaidCommissionUsd || 0);
        if (amount <= 0) {
          return reply(400, { error: "No unpaid commission balance to queue" });
        }
        // Financial guardrail: affiliate payouts ALWAYS route through Org Chart Needs you
        let escalation = null;
        if (orgGovernance) {
          escalation = await orgGovernance.createEscalation(
            {
              originAgentId: "finance",
              category: "financial",
              kind: "Affiliate payout",
              scope: "#growth",
              toolName: "stripe.payout_partner",
              appName: "Stripe Connect",
              title: `Approve $${amount.toLocaleString()} affiliate payout to ${partner.name}`,
              meta: `${partner.tier} · ${partner.conversions} attributed conversions ($${partner.revenueUsd.toLocaleString()} rev) · Executes Stripe Connect transfer upon approval`,
              financial: true,
            },
            await loadWorkspace(),
          );
        }
        const partners = hub.partners.map((p) =>
          p.id === pid
            ? {
                ...p,
                status: "payout_queued",
                pendingEscalationId: escalation?.id || null,
              }
            : p,
        );
        const updated = await store.save(hubId, { partners });
        notify(hubId);
        return reply(201, { hub: updated, escalation });
      }
    }

    // Rules CRUD + Evaluate
    if (req.method === "POST" && tail === "rules/evaluate") {
      const evaluated = evaluateHubRules(hub);
      const updated = await store.save(hubId, {
        creatives: evaluated.creatives,
        campaigns: evaluated.campaigns,
        rules: evaluated.rules,
        ruleRuns: evaluated.ruleRuns,
      });
      if (orgGovernance) {
        const ws = await loadWorkspace();
        for (const trig of evaluated.triggers) {
          if (trig.needsApproval) {
            await orgGovernance.createEscalation(
              {
                originAgentId: "ads-optimizer",
                category: "external",
                kind: "Budget scale",
                scope: "#growth",
                toolName: "ads.scale_budget",
                appName: "Ad Optimizer",
                title: `${trig.ruleName}: ${trig.target}`,
                meta: trig.action,
                financial: false,
              },
              ws,
            );
          }
        }
      }
      notify(hubId);
      return reply(200, { hub: updated, run: evaluated.runRecord });
    }

    if (req.method === "POST" && tail === "rules") {
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      if (!name) return reply(400, { error: "Rule name is required" });
      const rule = {
        id: `rl-${crypto.randomBytes(4).toString("hex")}`,
        name,
        enabled: true,
        platforms:
          Array.isArray(body.platforms) && body.platforms.length
            ? body.platforms
            : ["meta", "google", "bing", "x"],
        condition: String(body.condition || "Custom performance guardrail"),
        metric: String(body.metric || "roas_above"),
        threshold: Number(body.threshold ?? 3.5),
        minSpendUsd: Number(body.minSpendUsd ?? 300),
        action: String(body.action || "scale_budget_20"),
        requireApproval: Boolean(body.requireApproval ?? true),
        lastTriggeredAt: null,
        triggerCount: 0,
      };
      const updated = await store.save(hubId, {
        rules: [rule, ...(hub.rules || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, rule });
    }

    const rlMatch = tail.match(/^rules\/([^/]+)$/);
    if (rlMatch) {
      const rid = decodeURIComponent(rlMatch[1]);
      if (req.method === "PATCH") {
        const body = await readBody(req);
        const rules = (hub.rules || []).map((r) =>
          r.id === rid ? { ...r, ...body, id: rid } : r,
        );
        const updated = await store.save(hubId, { rules });
        notify(hubId);
        return reply(200, { hub: updated });
      }
      if (req.method === "DELETE") {
        const updated = await store.save(hubId, {
          rules: (hub.rules || []).filter((r) => r.id !== rid),
        });
        notify(hubId);
        return reply(200, { hub: updated });
      }
    }

    // Sync connected ad accounts (Meta, Google, Bing, X, TikTok, YouTube, LinkedIn)
    if (req.method === "POST" && tail === "accounts/sync") {
      const body = await readBody(req).catch(() => ({}));
      const synced = await syncHubAccounts(hub, vault, body.accountId || null);
      const updated = await store.save(hubId, {
        accounts: synced.accounts,
        campaigns: synced.campaigns,
      });
      notify(hubId);
      return reply(200, { hub: updated, synced: synced.synced });
    }

    // Import competitor ad from URL (Meta Ad Library, TikTok Creative Center, YouTube, X)
    if (req.method === "POST" && tail === "swipes/import-url") {
      const body = await readBody(req);
      const inspected = await inspectSwipeUrl(String(body.url || ""));
      if (!inspected.ok) return reply(400, { error: inspected.error });
      const swipe = {
        id: `sw-${crypto.randomBytes(4).toString("hex")}`,
        brand: inspected.brand,
        platform: inspected.platform,
        format: String(body.format || "Video"),
        hookText: inspected.hookText,
        angle: inspected.angle,
        daysRunning: 14,
        url: inspected.url,
        thumbnail: inspected.thumbnail,
        notes: String(body.notes || "Imported via Ad Library URL"),
        tags: [inspected.platform, "imported"],
        savedAt: new Date().toISOString(),
      };
      const updated = await store.save(hubId, {
        swipes: [swipe, ...(hub.swipes || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, swipe });
    }

    // Creative media upload (single or multi-file batch -> S3/R2 or local disk)
    const mediaMatch = tail.match(/^creatives\/([^/]+)\/media$/);
    if (mediaMatch && req.method === "POST") {
      if (!mediaStorage) {
        return reply(500, { error: "Media storage not configured" });
      }
      const cid = decodeURIComponent(mediaMatch[1]);
      const target = (hub.creatives || []).find((c) => c.id === cid);
      if (!target) return reply(404, { error: "Creative not found" });
      try {
        const body = await readBody(req);
        const s3Override = await resolveHubS3Override(hub, vault);
        const items =
          Array.isArray(body.files) && body.files.length > 0
            ? body.files
            : [body];
        const uploaded = [];
        for (const item of items.slice(0, 12)) {
          uploaded.push(await mediaStorage.saveMediaAsync(item, s3Override));
        }
        const now = new Date().toISOString();
        const creatives = hub.creatives.map((c) =>
          c.id === cid
            ? {
                ...c,
                media: uploaded[0],
                assets: [...uploaded, ...(c.assets || [])].slice(0, 30),
                updatedAt: now,
              }
            : c,
        );
        const updated = await store.save(hubId, { creatives });
        notify(hubId);
        return reply(201, {
          hub: updated,
          media: uploaded[0],
          assets: uploaded,
        });
      } catch (err) {
        return reply(400, {
          error: err instanceof Error ? err.message : "Upload failed",
        });
      }
    }

    // Real AI Image / Video Generation (Nano Banana, Veo, HeyGen)
    const genMediaMatch = tail.match(/^creatives\/([^/]+)\/generate-media$/);
    if (genMediaMatch && req.method === "POST") {
      const cid = decodeURIComponent(genMediaMatch[1]);
      const target = (hub.creatives || []).find((c) => c.id === cid);
      if (!target) return reply(404, { error: "Creative not found" });
      const body = await readBody(req).catch(() => ({}));
      const provider = ["nano_banana", "veo", "heygen"].includes(body.provider)
        ? body.provider
        : "nano_banana";
      const ratio = String(body.ratio || target.ratios?.[0] || "9:16");
      const s3Override = await resolveHubS3Override(hub, vault);
      const gen = await generateCreativeMediaAsset({
        hub,
        creative: target,
        provider,
        ratio,
        prompt: body.prompt,
        vault,
        mediaStorage,
        s3Override,
      });
      const now = new Date().toISOString();
      const creatives = hub.creatives.map((c) =>
        c.id === cid
          ? {
              ...c,
              media: gen.asset,
              assets: [gen.asset, ...(c.assets || [])].slice(0, 30),
              updatedAt: now,
            }
          : c,
      );
      const updated = await store.save(hubId, { creatives });
      notify(hubId);
      return reply(201, { hub: updated, ...gen });
    }

    // Frame-accurate timecode comments on creatives
    const cmCreateMatch = tail.match(/^creatives\/([^/]+)\/comments$/);
    if (cmCreateMatch && req.method === "POST") {
      const cid = decodeURIComponent(cmCreateMatch[1]);
      const target = (hub.creatives || []).find((c) => c.id === cid);
      if (!target) return reply(404, { error: "Creative not found" });
      const body = await readBody(req);
      const text = String(body.text || "").trim();
      if (!text) return reply(400, { error: "Comment text is required" });
      const comment = {
        id: `cm-${crypto.randomBytes(4).toString("hex")}`,
        sec: Math.max(0, Math.round(Number(body.sec) || 0)),
        author: String(body.author || personId || "Team"),
        text,
        resolved: false,
        at: new Date().toISOString(),
      };
      const creatives = hub.creatives.map((c) =>
        c.id === cid
          ? {
              ...c,
              comments: [...(c.comments || []), comment].sort(
                (a, b) => a.sec - b.sec,
              ),
              updatedAt: comment.at,
            }
          : c,
      );
      const updated = await store.save(hubId, { creatives });
      notify(hubId);
      return reply(201, { hub: updated, comment });
    }

    const cmPatchMatch = tail.match(/^creatives\/([^/]+)\/comments\/([^/]+)$/);
    if (cmPatchMatch && req.method === "PATCH") {
      const cid = decodeURIComponent(cmPatchMatch[1]);
      const cmid = decodeURIComponent(cmPatchMatch[2]);
      const body = await readBody(req);
      const creatives = (hub.creatives || []).map((c) =>
        c.id === cid
          ? {
              ...c,
              comments: (c.comments || []).map((cm) =>
                cm.id === cmid
                  ? { ...cm, resolved: Boolean(body.resolved) }
                  : cm,
              ),
            }
          : c,
      );
      const updated = await store.save(hubId, { creatives });
      notify(hubId);
      return reply(200, { hub: updated });
    }

    // 1-Click AI Hook & Variant Generator (mined from hub buyer objections)
    const genMatch = tail.match(/^creatives\/([^/]+)\/generate$/);
    if (genMatch && req.method === "POST") {
      const cid = decodeURIComponent(genMatch[1]);
      const target = (hub.creatives || []).find((c) => c.id === cid);
      if (!target) return reply(404, { error: "Creative not found" });
      const topObj = (hub.objections || [])[0];
      const angle = target.angle || target.title;
      const generatedHooks = [
        {
          id: `h-${crypto.randomBytes(3).toString("hex")}`,
          label: "AI Hook · Pattern interrupt",
          visual: "Hard cut to live timer + before/after screen",
          line: `Still doing ${angle.toLowerCase().slice(0, 42)} the slow way? Watch this 20-second swap.`,
          overlay: "20-SEC WORKFLOW SWAP",
          hookRate: 0,
        },
        {
          id: `h-${crypto.randomBytes(3).toString("hex")}`,
          label: "AI Hook · Objection flip",
          visual: "Direct-to-camera myth bust with proof overlay",
          line: topObj
            ? `Everyone says “${topObj.quote.slice(0, 46)}” — here's what happens in 60 seconds.`
            : "Most teams think switching takes weeks. Watch it run live.",
          overlay: "OBJECTION BUSTED",
          hookRate: 0,
        },
        {
          id: `h-${crypto.randomBytes(3).toString("hex")}`,
          label: "AI Hook · Outcome proof",
          visual: "Zoom into revenue / deposit confirmation notification",
          line: "One clean link replaced 4 back-and-forth emails and closed on the spot.",
          overlay: "CLOSED IN ONE LINK",
          hookRate: 0,
        },
      ];
      const nextRatios = Array.from(
        new Set([...(target.ratios || []), "9:16", "4:5", "1:1"]),
      );
      const creatives = hub.creatives.map((c) =>
        c.id === cid
          ? {
              ...c,
              hooks: [...generatedHooks, ...(c.hooks || [])].slice(0, 6),
              ratios: nextRatios,
              updatedAt: new Date().toISOString(),
            }
          : c,
      );
      const updated = await store.save(hubId, { creatives });
      notify(hubId);
      return reply(201, {
        hub: updated,
        generated: generatedHooks.length,
        ratios: nextRatios,
      });
    }

    // AdManage-style multi-ratio / multi-network bulk launcher
    const bulkMatch = tail.match(/^creatives\/([^/]+)\/bulk-launch$/);
    if (bulkMatch && req.method === "POST") {
      const cid = decodeURIComponent(bulkMatch[1]);
      const target = (hub.creatives || []).find((c) => c.id === cid);
      if (!target) return reply(404, { error: "Creative not found" });
      const body = await readBody(req);
      const plan = buildBulkLaunchPlan(hub, target, body);
      const needsApproval = plan.totalDailyBudgetUsd > hub.autoScaleLimitUsd;
      const stamped = [];
      for (const cmp of plan.campaigns) {
        const draft = { ...cmp, status: needsApproval ? "paused" : "active" };
        const pushed = !needsApproval
          ? await pushCampaignToNetwork({
              hub,
              campaign: draft,
              action: "create",
              vault,
            })
          : { externalId: null, mode: "pending_approval" };
        stamped.push({
          ...draft,
          externalId: pushed.externalId || null,
          pushMode: pushed.mode,
        });
      }
      const creatives = hub.creatives.map((c) =>
        c.id === cid
          ? {
              ...c,
              stage: "live",
              platforms: Array.from(
                new Set([
                  ...(c.platforms || []),
                  ...stamped.map((s) => s.platform),
                ]),
              ),
              updatedAt: new Date().toISOString(),
            }
          : c,
      );
      const updated = await store.save(hubId, {
        creatives,
        campaigns: [...stamped, ...(hub.campaigns || [])],
      });

      let escalation = null;
      if (orgGovernance && needsApproval) {
        escalation = await orgGovernance.createEscalation(
          {
            originAgentId: "marketing",
            category: "external",
            kind: "Bulk ad launch",
            scope: "#growth",
            toolName: "ads.bulk_launch",
            appName: "Ad Factory",
            title: `Approve ${plan.totalAds}-ad bulk launch for ${target.code} ($${plan.totalDailyBudgetUsd}/day)`,
            meta: `${stamped.length} networks · Exceeds $${hub.autoScaleLimitUsd}/day auto-launch cap`,
            financial: false,
          },
          await loadWorkspace(),
        );
      }
      notify(hubId);
      return reply(201, {
        hub: updated,
        totalAds: plan.totalAds,
        campaignsCreated: stamped.length,
        needsApproval,
        escalation,
      });
    }

    // First-party pixel / CAPI event log + 1-click test conversion
    if (req.method === "GET" && tail === "events") {
      const events = await store.listEvents(hubId, 40);
      const avgEmq = events.length
        ? Number(
            (
              events.reduce((s, e) => s + (e.emqScore || 8.6), 0) /
              events.length
            ).toFixed(1),
          )
        : 8.9;
      return reply(200, { events, avgEmq });
    }

    if (req.method === "POST" && tail === "events/test") {
      const body = await readBody(req).catch(() => ({}));
      const topPartner = (hub.partners || [])[0];
      const topCreative =
        (hub.creatives || []).find(
          (c) => c.stage === "winner" || c.stage === "live",
        ) || (hub.creatives || [])[0];
      const out = await processMarketingConversion({
        store,
        hub,
        body: {
          eventType: "purchase",
          sessionId: `sim_${crypto.randomBytes(3).toString("hex")}`,
          clickId: `fb.1.${Date.now()}.${crypto.randomBytes(3).toString("hex")}`,
          clickSource: body.platform || "meta",
          utmSource: body.platform || "meta",
          utmCampaign: "advantage-ugc",
          utmContent: topCreative ? `${topCreative.code}_h1_9x16` : "ad-104",
          refCode: body.includePartner && topPartner ? topPartner.code : "",
          revenueUsd: Number(body.revenueUsd) || 495,
          orderId: `ord_${Date.now().toString(36)}`,
        },
        broadcast,
      });
      const events = await store.listEvents(hubId, 40);
      return reply(201, {
        hub: out.hub,
        event: out.event,
        emqScore: out.emqScore,
        events,
      });
    }

    // Background @ads-optimizer rule scheduler cadence
    if (req.method === "PATCH" && tail === "scheduler") {
      const body = await readBody(req);
      const cadence = ["manual", "15m", "hourly", "6h"].includes(body.cadence)
        ? body.cadence
        : "manual";
      const updated = await store.save(hubId, {
        commissionConfig: {
          ...(hub.commissionConfig || {}),
          optimizerCadence: cadence,
        },
      });
      notify(hubId);
      return reply(200, { hub: updated, cadence });
    }

    // OAuth 2.0 Start (Meta, Google, Bing, TikTok, X, LinkedIn)
    if (req.method === "POST" && tail === "oauth/start") {
      if (!oauth) return reply(500, { error: "OAuth manager unavailable" });
      const body = await readBody(req);
      const platform = String(body.platform || "").toLowerCase();
      const callbackOrigin =
        String(body.callbackOrigin || "").trim() || "http://127.0.0.1:4152";
      const started = oauth.startOAuth({
        platform,
        hubId,
        callbackOrigin,
        returnUrl: body.returnUrl || callbackOrigin,
      });
      return reply(started.ok ? 200 : 400, started);
    }

    // Store encrypted Vault credentials for S3/R2, Stripe, and AI Media Providers
    if (req.method === "POST" && tail === "integrations/credentials") {
      const body = await readBody(req);
      const kind = String(body.kind || "");
      const cfg = { ...(hub.commissionConfig || {}) };

      if (kind === "s3") {
        cfg.storageConfig = {
          bucket: String(body.bucket || "").trim(),
          endpoint: String(body.endpoint || "").trim(),
          region: String(body.region || "auto").trim(),
          cdnPublicUrl: String(body.cdnPublicUrl || "").trim(),
        };
        if (vault?.setSecret && body.accessKeyId && body.secretAccessKey) {
          await vault.setSecret({
            handle: `vault://marketing/${hubId}/s3`,
            label: `Marketing S3/R2 (${hub.name})`,
            value: JSON.stringify({
              accessKeyId: String(body.accessKeyId).trim(),
              secretAccessKey: String(body.secretAccessKey).trim(),
            }),
          });
        }
      } else if (kind === "stripe") {
        cfg.stripeConnected = true;
        if (vault?.setSecret && body.secretKey) {
          await vault.setSecret({
            handle: `vault://marketing/${hubId}/stripe`,
            label: `Stripe Connect Secret (${hub.name})`,
            value: String(body.secretKey).trim(),
          });
        }
        if (vault?.setSecret && body.webhookSecret) {
          await vault.setSecret({
            handle: `vault://marketing/${hubId}/stripe_webhook`,
            label: `Stripe Webhook Signing Secret (${hub.name})`,
            value: String(body.webhookSecret).trim(),
          });
        }
      } else if (kind === "ai") {
        const provider = ["nano_banana", "veo", "heygen"].includes(
          body.provider,
        )
          ? body.provider
          : "nano_banana";
        cfg.aiProviders = {
          ...(cfg.aiProviders || {}),
          [provider]: true,
        };
        if (vault?.setSecret && body.apiKey) {
          await vault.setSecret({
            handle: `vault://marketing/${hubId}/ai/${provider}`,
            label: `AI Creative Provider ${provider} (${hub.name})`,
            value: String(body.apiKey).trim(),
          });
        }
      } else {
        return reply(400, { error: "Unsupported integration kind" });
      }

      const updated = await store.save(hubId, { commissionConfig: cfg });
      notify(hubId);
      return reply(200, { hub: updated });
    }

    // 1-Click Live Stripe `invoice.paid` Webhook Test Attribution
    if (req.method === "POST" && tail === "webhooks/stripe/test") {
      const body = await readBody(req).catch(() => ({}));
      const topPartner = (hub.partners || [])[0];
      const topCreative = (hub.creatives || [])[0];
      const amountUsd = Number(body.revenueUsd) || 790;
      const syntheticStripeEvent = {
        id: `evt_in_${crypto.randomBytes(5).toString("hex")}`,
        type: "invoice.paid",
        data: {
          object: {
            id: `in_${crypto.randomBytes(4).toString("hex")}`,
            amount_paid: Math.round(amountUsd * 100),
            currency: "usd",
            customer_email: "owner@acmeremodel.com",
            metadata: {
              hub_id: hubId,
              ref_code: topPartner?.code || "",
              utm_source: "meta",
              utm_content: topCreative?.code || "AD-104",
              fbclid: `fb.1.${Date.now()}.stripe`,
            },
          },
        },
      };
      const parsed = parseStripeAttributionEvent(syntheticStripeEvent);
      const out = await processMarketingConversion({
        store,
        hub,
        body: parsed,
        vault,
        broadcast,
      });
      const events = await store.listEvents(hubId, 40);
      return reply(201, {
        hub: out.hub,
        event: out.event,
        emqScore: out.emqScore,
        capiDeliveries: out.capiDeliveries,
        events,
      });
    }

    return null;
  };
}
