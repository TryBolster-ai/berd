import { MarketingError } from "../errors.mjs";
import { newId } from "../ids.mjs";
import { RULE_METRICS } from "../rules.mjs";
import { AD_PLATFORMS } from "../store.mjs";

const atLeast0 = (value) => {
  const n = Number(value);
  if (!(Number.isFinite(n) && n >= 0))
    throw new MarketingError("Enter a number of 0 or more");
  return n;
};
const READ = {
  name: (v) => {
    const name = String(v ?? "")
      .trim()
      .slice(0, 120);
    if (!name) throw new MarketingError("Enter a name");
    return name;
  },
  enabled: Boolean,
  metric: (v) => {
    if (!RULE_METRICS.includes(v))
      throw new MarketingError("HQ does not know that kind of rule");
    return v;
  },
  platforms: (v) => AD_PLATFORMS.filter((p) => v.includes(p)),
  threshold: atLeast0,
  minSpendUsd: atLeast0,
};
const read = (body) =>
  Object.fromEntries(
    Object.entries(READ)
      .filter(([key]) => body[key] !== undefined)
      .map(([key, readOne]) => [key, readOne(body[key])]),
  );

export const ruleRoutes = ({ approvals }) => ({
  "POST rules": async ({ body, manage, edit }) => {
    manage();
    const sent = await body();
    const rule = {
      platforms: ["meta"],
      minSpendUsd: 300,
      ...read({ name: "", metric: "", threshold: "x", ...sent }),
      id: newId("rl"),
      enabled: true,
      lastTriggeredAt: null,
      triggerCount: 0,
    };
    await edit((hub) => ({ rules: [rule, ...hub.rules] }));
    return { rule };
  },
  "PATCH rules/:id": async ({ params, body, manage, edit }) => {
    manage();
    const fields = read(await body());
    await edit((hub) => ({
      rules: hub.rules.map((r) =>
        r.id === params.id ? { ...r, ...fields } : r,
      ),
    }));
  },
  "DELETE rules/:id": async ({ params, manage, edit }) => {
    manage();
    await edit((hub) => ({
      rules: hub.rules.filter((r) => r.id !== params.id),
    }));
  },
  "POST rules/run": async ({ hub, manage }) => {
    manage();
    return { run: await approvals.runRules(hub.id) };
  },
});
