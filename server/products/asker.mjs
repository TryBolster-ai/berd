import { ProductError } from "./errors.mjs";
import { nowIso } from "./store.mjs";

/** Building stops here until a person says to go on. */
export class LimitError extends ProductError {}

export const usageName = (productId) => `pm:${productId}`;

/* A model HQ has no price for is counted as one of the dearest. Counted as nothing, it
   would never reach a limit. */
const DEAR = { input: 10, output: 50 };
const cautiousCost = (input, output) =>
  (input * DEAR.input + output * DEAR.output) / 1_000_000;

const dollars = (usd) => `$${Number(usd.toFixed(2))}`;

/**
 * Asks a model for a product manager, within what may be spent. The limits are checked
 * before each request, so one can go over by what a single request costs.
 */
export function createAsker({ db, store, complete }) {
  async function spentThisMonth(productId) {
    const row = await db.queryOne(
      `SELECT
         COALESCE(SUM(estimated_cost_usd), 0) AS known,
         COALESCE(SUM(CASE WHEN estimated_cost_usd = 0 THEN input_tokens ELSE 0 END), 0) AS unpriced_in,
         COALESCE(SUM(CASE WHEN estimated_cost_usd = 0 THEN output_tokens ELSE 0 END), 0) AS unpriced_out
       FROM ai_usage_log WHERE agent_id = ? AND created_at >= ?`,
      [usageName(productId), `${nowIso().slice(0, 7)}-01`],
    );
    return (
      Number(row.known) +
      cautiousCost(Number(row.unpriced_in), Number(row.unpriced_out))
    );
  }

  /** `changeId` is the change this is for, which has a limit of its own. */
  async function ask(productId, request, changeId = null) {
    const { settings } = await store.get(productId);
    if ((await spentThisMonth(productId)) >= settings.monthLimitUsd)
      throw new LimitError(
        `It reached its limit of ${dollars(settings.monthLimitUsd)} for this month. You can raise it in its settings`,
        409,
      );
    if (changeId) {
      const { costUsd, limitUsd } = await store.change(changeId);
      if (costUsd >= limitUsd)
        throw new LimitError(
          `It reached its limit of ${dollars(limitUsd)} for this change`,
          409,
        );
    }
    const answer = await complete({
      maxTokens: 16_000,
      effort: "medium",
      ...request,
      agentId: usageName(productId),
    });
    if (!answer.live) throw new ProductError(answer.reason, 409);
    if (changeId)
      await db.exec(
        "UPDATE pm_changes SET cost_usd = cost_usd + ? WHERE id = ?",
        [
          answer.costUsd ??
            cautiousCost(answer.inputTokens, answer.outputTokens),
          changeId,
        ],
      );
    return answer;
  }

  return { ask, spentThisMonth };
}
