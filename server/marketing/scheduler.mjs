import { evaluateHubRules } from "./routes.mjs";

const CADENCE_MS = {
  "15m": 15 * 60 * 1000,
  hourly: 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
};

/**
 * Lightweight background optimizer loop for `@ads-optimizer`.
 * Checks hubs once per minute and executes rules only when a hub's configured
 * cadence (`15m` | `hourly` | `6h`) has elapsed. Timer is unref'd so Node
 * test runners and CLI tools exit cleanly.
 */
export function startMarketingScheduler({
  adapter,
  store,
  orgGovernance,
  broadcast,
}) {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const rows = await adapter.queryAll("SELECT id FROM hq_marketing_hubs");
      const nowMs = Date.now();
      for (const row of rows) {
        const hub = await store.get(row.id);
        if (!hub || hub.status !== "active") continue;
        const cadence = hub.commissionConfig?.optimizerCadence || "manual";
        const intervalMs = CADENCE_MS[cadence];
        if (!intervalMs) continue;

        const lastRunIso = hub.ruleRuns?.[0]?.at || null;
        if (lastRunIso && nowMs - Date.parse(lastRunIso) < intervalMs) {
          continue;
        }

        const evaluated = evaluateHubRules(hub);
        if (evaluated.triggers.length === 0) continue;

        await store.save(hub.id, {
          creatives: evaluated.creatives,
          campaigns: evaluated.campaigns,
          rules: evaluated.rules,
          ruleRuns: evaluated.ruleRuns,
        });

        if (orgGovernance) {
          const users = await adapter.queryAll(
            "SELECT id, name, handle, reports_to FROM users",
          );
          const agents = await adapter.queryAll(
            "SELECT id, name, handle, reports_to FROM agents",
          );
          const ws = {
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
        broadcast?.("marketing_changed", { hubId: hub.id });
      }
    } catch {
      // Never crash the server from a background optimizer tick
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, 60_000);
  timer.unref?.();

  return {
    tick,
    stop: () => clearInterval(timer),
  };
}
