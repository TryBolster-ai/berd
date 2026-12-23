import { cautiousCostOf } from "../models/prices.mjs";
import { picksFor } from "./agents.mjs";
import { LimitError, ProductError, Stopped } from "./errors.mjs";
import { nowIso } from "./store.mjs";

export const usageName = (productId) => `pm:${productId}`;

/* Several agents at once reach a provider's own limits sooner, and an hour of work should
   not be lost because it was busy for a minute. */
const WAITS_MS = [5_000, 20_000, 60_000];
const mayHelpToWait = (err) => err.busy || err.statusCode === 502;

/** A person can do something about a model that does not answer, so they are told which. */
function inPlainWords(err) {
  if (!err.model) return err;
  console.error("[products]", err.message);
  return new ProductError(
    err.busy
      ? `${err.model} is too busy now. Try again later, or pick another agent for this`
      : `${err.model} could not do this. Pick another agent for it, or try again`,
    502,
  );
}

const dollars = (usd) => `$${Number(usd.toFixed(2))}`;

/**
 * Asks a model for a product manager, within what may be spent. The limits are checked
 * before each request, so agents that work at the same time can go over by what one
 * request of each costs.
 *
 * Whether the change is still wanted is checked here as well, and again after each wait.
 * Every request goes through here, so after Stop an agent pays for no more than the one
 * it is waiting for, whatever it was doing.
 *
 * `mine(change)` gives the change as it is now, or null when that work is over.
 */
export function createAsker({
  db,
  store,
  mine,
  complete,
  pause = (ms) => new Promise((done) => setTimeout(done, ms)),
}) {
  async function spentThisMonth(productId) {
    const row = await db.queryOne(
      `SELECT
         COALESCE(SUM(estimated_cost_usd), 0) AS known,
         COALESCE(SUM(CASE WHEN estimated_cost_usd = 0 THEN input_tokens - cached_tokens ELSE 0 END), 0) AS unpriced_in,
         COALESCE(SUM(CASE WHEN estimated_cost_usd = 0 THEN cached_tokens ELSE 0 END), 0) AS unpriced_cached,
         COALESCE(SUM(CASE WHEN estimated_cost_usd = 0 THEN output_tokens ELSE 0 END), 0) AS unpriced_out
       FROM ai_usage_log WHERE agent_id = ? AND created_at >= ?`,
      [usageName(productId), `${nowIso().slice(0, 7)}-01`],
    );
    return (
      Number(row.known) +
      cautiousCostOf(Number(row.unpriced_in), Number(row.unpriced_out), {
        cacheRead: Number(row.unpriced_cached),
      })
    );
  }

  async function stillWanted(change) {
    const now = await mine(change);
    if (!now) throw new Stopped();
    return now;
  }

  async function patiently(request, change) {
    for (const wait of WAITS_MS) {
      try {
        return await complete(request);
      } catch (err) {
        if (!mayHelpToWait(err)) throw inPlainWords(err);
        await pause(wait);
        if (change) await stillWanted(change);
      }
    }
    return complete(request).catch((err) => {
      throw inPlainWords(err);
    });
  }

  /** `role` is one of ROLES, and decides which model is asked. `claimed` is the change
      this is for, as it was taken on. It has a limit of its own and may have its own
      models. */
  async function ask(productId, { role = "plan", ...request }, claimed = null) {
    const product = await store.get(productId);
    const { settings } = product;
    const change = claimed && (await stillWanted(claimed));
    if ((await spentThisMonth(productId)) >= settings.monthLimitUsd)
      throw new LimitError(
        `It reached its limit of ${dollars(settings.monthLimitUsd)} for this month. You can raise it in its settings`,
        409,
      );
    if (change && change.costUsd >= change.limitUsd)
      throw new LimitError(
        `It reached its limit of ${dollars(change.limitUsd)} for this change`,
        409,
      );
    const answer = await patiently(
      {
        maxTokens: 16_000,
        effort: "medium",
        ...request,
        picks: picksFor(role, product, change),
        agentId: usageName(productId),
      },
      change,
    );
    if (!answer.live) throw new ProductError(answer.reason, 409);
    if (change)
      await db.exec(
        "UPDATE pm_changes SET cost_usd = cost_usd + ? WHERE id = ?",
        [
          // As the month counts it, where text to keep is part of the new text.
          answer.costUsd ??
            cautiousCostOf(
              answer.inputTokens + answer.cacheWritten,
              answer.outputTokens,
              { cacheRead: answer.cacheRead },
            ),
          change.id,
        ],
      );
    return answer;
  }

  return { ask, spentThisMonth };
}
