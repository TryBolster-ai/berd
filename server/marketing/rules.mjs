import { nextCode, newCreative } from "./creatives.mjs";
import { newId } from "./ids.mjs";

/** How long a campaign is left alone after somebody was asked about its budget, so that a
    "no" is not followed by the same question an hour later. */
const ASK_AGAIN_MS = 7 * 86_400_000;

const rule = (id, rest) => ({
  id,
  enabled: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  ...rest,
});

/** What a new hub starts with. */
export const defaultRules = () => [
  rule("rl-1", {
    name: "Stop cuts that lose money",
    platforms: ["meta"],
    metric: "roas_below",
    threshold: 1.5,
    minSpendUsd: 300,
  }),
  rule("rl-2", {
    name: "Give winners 20% more",
    platforms: ["meta", "google", "youtube"],
    metric: "roas_above",
    threshold: 3.8,
    minSpendUsd: 1500,
  }),
  rule("rl-3", {
    name: "New hook when people saw it too often",
    platforms: ["meta"],
    metric: "frequency_above",
    threshold: 3.2,
    minSpendUsd: 500,
  }),
  rule("rl-4", {
    name: "New hook for a cut that holds people",
    platforms: ["meta"],
    metric: "hidden_gem",
    threshold: 42,
    minSpendUsd: 500,
  }),
];

export const RULE_METRICS = [
  "roas_below",
  "roas_above",
  "frequency_above",
  "hidden_gem",
];

/** Rules that ask for a person. More money a day always does, whoever wrote the rule. */
export const asksFirst = ({ metric }) => metric === "roas_above";

/**
 * What the rules of a hub say to its numbers of the last thirty days.
 *
 * `creatives` is the new list: cuts that are stopped or begun in the factory of HQ. The ads
 * themselves go on, because a cut can be in several of them. `raises` are budgets to ask
 * somebody about. Nothing here changes a campaign.
 */
export function applyRules(hub, campaignNumbers, now = new Date()) {
  const at = now.toISOString();
  const actions = [];
  const raises = [];
  let creatives = [...hub.creatives];

  const spawn = (parent, title, note) => {
    const child = newCreative(hub, {
      ...parent,
      code: nextCode(creatives),
      title,
      stage: "script",
      parentId: parent.id,
      iterationNote: note,
    });
    creatives = [child, ...creatives];
    return `Started ${child.code} with a new hook`;
  };
  const hasChild = (id, stages) =>
    creatives.some(
      (c) => c.parentId === id && (!stages || stages.includes(c.stage)),
    );

  const rules = hub.rules.map((rule) => {
    if (!rule.enabled) return rule;
    const before = actions.length;
    const note = (target, action) =>
      actions.push({
        ruleId: rule.id,
        ruleName: rule.name,
        target,
        action,
        needsApproval: asksFirst(rule),
        at,
      });

    if (rule.metric === "roas_above") {
      for (const c of hub.campaigns) {
        const { spend = 0, roas = 0 } = campaignNumbers[c.id] ?? {};
        if (
          c.status !== "active" ||
          !c.dailyBudgetUsd ||
          c.sharedBudget ||
          c.pendingChange ||
          now - Date.parse(c.budgetAskedAt ?? 0) < ASK_AGAIN_MS ||
          !rule.platforms.includes(c.platform) ||
          spend < rule.minSpendUsd ||
          roas < rule.threshold
        )
          continue;
        const dailyBudget = Math.round(c.dailyBudgetUsd * 1.2);
        raises.push({ campaignId: c.id, dailyBudget, ruleName: rule.name });
        note(
          c.name,
          `Asked to raise its daily budget from ${c.dailyBudgetUsd} to ${dailyBudget}`,
        );
      }
    } else
      for (const c of hub.creatives) {
        const m = c.metrics;
        if (c.stage !== "live" || !(m.spendUsd >= rule.minSpendUsd)) continue;
        const name = `${c.code} · ${c.title}`;
        if (rule.metric === "roas_below" && m.roas < rule.threshold) {
          creatives = creatives.map((other) =>
            other.id === c.id
              ? {
                  ...other,
                  stage: "killed",
                  iterationNote: `Stopped by "${rule.name}" at ${m.roas}x`,
                  updatedAt: at,
                }
              : other,
          );
          note(name, "Moved to Killed. Pause its ads in the network too");
        } else if (
          rule.metric === "frequency_above" &&
          m.frequency >= rule.threshold &&
          !hasChild(c.id, ["brief", "script"])
        )
          note(
            name,
            spawn(
              c,
              `${c.code} refresh`,
              `People saw ${c.code} ${m.frequency} times each`,
            ),
          );
        else if (
          rule.metric === "hidden_gem" &&
          m.hookRate > 0 &&
          m.hookRate < 25 &&
          m.holdRate >= rule.threshold &&
          !hasChild(c.id)
        )
          note(
            name,
            spawn(
              c,
              `${c.code} with new hooks`,
              `${m.hookRate}% stop for it, but ${m.holdRate}% of them stay. Keep the body and change the opening.`,
            ),
          );
      }

    const fired = actions.length - before;
    return fired
      ? {
          ...rule,
          lastTriggeredAt: at,
          triggerCount: (rule.triggerCount ?? 0) + fired,
        }
      : rule;
  });

  const run = { id: newId("run"), at, triggered: actions.length, actions };
  return {
    creatives,
    rules,
    ruleRuns: [run, ...hub.ruleRuns].slice(0, 20),
    run,
    raises,
  };
}
