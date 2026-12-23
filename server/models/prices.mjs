/* US dollars per million tokens. No provider's model list includes prices, so
   they are kept here by hand. A model that is missing still works: its use is
   counted as unpriced instead of being given a made-up cost.

   `cached` is for text the provider kept from an earlier request. Most ask a tenth of
   the price of new text for it, so only the others have it here. */
const PRICES = {
  "claude-fable-5-2": { input: 8, cached: 0.2, output: 40 },
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-opus-5-6": { input: 4, cached: 0.2, output: 20 },
  "claude-opus-5-5": { input: 4, cached: 0.2, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-sonnet-5-6": { input: 2, cached: 0.1, output: 10 },
  "claude-sonnet-5-5": { input: 2, cached: 0.1, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  // Longer prompts, over 100K tokens, cost five times this.
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-haiku-4-5-20251001": { input: 1, output: 5 },
  // OpenAI charges more for prompts over 272K tokens. HQ's are far shorter.
  "gpt-6.3-astra": { input: 8, cached: 0.4, output: 40 },
  "gpt-6.2-astra": { input: 8, cached: 0.4, output: 40 },
  "gpt-6-astra": { input: 10, output: 50 },
  "gpt-6.2-sol": { input: 2, cached: 0.1, output: 10 },
  "gpt-6.1-sol": { input: 2, cached: 0.1, output: 10 },
  "gpt-6-sol": { input: 2, output: 10 },
  "gpt-6.1-terra": { input: 1, cached: 0.05, output: 5 },
  "gpt-6-luna": { input: 0.1, output: 0.5 },
  "gpt-5.6-sol": { input: 5, output: 30 },
  "gpt-5.6-terra": { input: 2, output: 12 },
  "gpt-5.6-luna": { input: 0.2, output: 1.2 },
  "gpt-5.5": { input: 5, output: 30 },
  "gpt-5.4": { input: 2.5, output: 15 },
  "gpt-5.4-mini": { input: 0.75, output: 4.5 },
  "gpt-5.4-nano": { input: 0.2, output: 1.25 },
  "gpt-5.2": { input: 1.75, output: 14 },
  "gpt-5.1": { input: 1.25, output: 10 },
  "gpt-4.1": { input: 2, cached: 0.5, output: 8 },
  "gpt-4.1-mini": { input: 0.4, cached: 0.1, output: 1.6 },
  "gpt-4o": { input: 2.5, cached: 1.25, output: 10 },
  "gpt-4o-mini": { input: 0.15, cached: 0.075, output: 0.6 },
  "gemini-4-carbon": { input: 4, cached: 0.2, output: 20 },
  "gemini-4-neon": { input: 3, cached: 0.15, output: 15 },
  "gemini-4-hydrogen": { input: 1.5, cached: 0.075, output: 7.5 },
  // The prices from January 1, 2027. Until then these two cost half.
  "gemini-3.8-flash": { input: 1.5, output: 7.5 },
  "gemini-3.6-flash": { input: 1.5, output: 7.5 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
};

const CACHE_READ = 0.1;
/** What Anthropic and OpenAI ask for keeping text, against the price of new text. */
const CACHE_WRITE = 1.25;
/** $10 for 1,000 searches of the web. */
const SEARCH = 0.01;
/* For a model without a price, where a limit has to hold: as one of the dearest. Counted
   as nothing, it would never reach a limit. */
const DEAR = { input: 10, output: 50 };

function dollarsAt(
  price,
  inputTokens,
  outputTokens,
  { cacheRead = 0, cacheWritten = 0, searches = 0 } = {},
) {
  const dollars =
    ((inputTokens + cacheWritten * CACHE_WRITE) * price.input +
      cacheRead * (price.cached ?? price.input * CACHE_READ) +
      outputTokens * price.output) /
      1_000_000 +
    searches * SEARCH;
  return Number(dollars.toFixed(6));
}

/** The cost in dollars, or null when the price is not known. `inputTokens` is only the
    new text. `more` is what a provider kept, and the searches of the web. */
export const costOf = (model, inputTokens, outputTokens, more) =>
  Object.hasOwn(PRICES, model)
    ? dollarsAt(PRICES[model], inputTokens, outputTokens, more)
    : null;

/** What a limit counts for a model without a price, and so also what a change and a month
    show for it. It is more than the likely cost. */
export const cautiousCostOf = (inputTokens, outputTokens, more) =>
  dollarsAt(DEAR, inputTokens, outputTokens, more);
