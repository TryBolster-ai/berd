/** An answer of a model, as it streams in from its maker. */
const sse = (text) =>
  [
    { type: "message_start", message: { usage: { input_tokens: 10 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text } },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn" },
      usage: { output_tokens: 5 },
    },
  ]
    .map((e) => `data: ${JSON.stringify(e)}\n\n`)
    .join("");

/**
 * Stands in for the model. Each call takes the next of `answers`, or runs it, and
 * leaves what it was asked in `requests`. Everything on this computer is still reached.
 */
export function standInModel() {
  const realFetch = globalThis.fetch;
  const realKey = process.env.ANTHROPIC_API_KEY;
  const model = {
    answers: [],
    requests: [],
    forget() {
      model.answers = [];
      model.requests = [];
    },
    leave() {
      globalThis.fetch = realFetch;
      if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = realKey;
    },
  };
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("http://127.0.0.1")) return realFetch(url, init);
    model.requests.push(init.body ? JSON.parse(init.body) : null);
    const next = model.answers.shift();
    return new Response(sse(typeof next === "function" ? await next() : next));
  };
  return model;
}
