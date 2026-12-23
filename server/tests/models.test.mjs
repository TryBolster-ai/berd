import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { chooseModel } from "../models/choose.mjs";
import { cautiousCostOf, costOf } from "../models/prices.mjs";
import { providerById } from "../models/providers.mjs";
import { ModelGatewayService } from "../services/modelGateway.mjs";
import { startServer } from "./helpers.mjs";

/** Stands in for all three providers. */
const world = { lists: {}, sent: [], gone: new Set() };
const realFetch = globalThis.fetch;
const ENV = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
];
const realEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
let hq;

const claude = (id, extra = {}) => ({
  id,
  display_name: id.toUpperCase(),
  line: id.split("-")[1],
  lifecycle: "active",
  created_at: "2026-09-01T00:00:00Z",
  max_tokens: 128_000,
  capabilities: {
    effort: { low: { supported: true }, high: { supported: true } },
    thinking: { types: { adaptive: { supported: true } } },
  },
  ...extra,
});
const sse = (events) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""));

before(() => {
  for (const k of ENV) delete process.env[k];
  globalThis.fetch = async (url, init) => {
    const { hostname, pathname, searchParams } = new URL(url);
    if (hostname === "127.0.0.1") return realFetch(url, init);
    new Headers(init?.headers); // Refuses a broken key, as the real one does.
    const list = world.lists[hostname];
    if (!init?.method) {
      if (typeof list === "number") return new Response("{}", { status: list });
      if (hostname === "generativelanguage.googleapis.com")
        return Response.json({ models: list });
      // Two pages, to prove the second is read.
      const cursor = searchParams.get("after_id") ?? searchParams.get("after");
      const start = cursor ? list.findIndex((m) => m.id === cursor) + 1 : 0;
      const data = list.slice(start, start + 2);
      return Response.json({
        data,
        has_more: start + 2 < list.length,
        last_id: data.at(-1)?.id,
      });
    }
    const body = JSON.parse(init.body);
    world.sent.push({ hostname, pathname, body });
    if (world.gone.has(body.model)) return new Response("no", { status: 404 });
    if (hostname === "api.anthropic.com")
      return sse([
        { type: "message_start", message: { usage: { input_tokens: 10 } } },
        { type: "content_block_delta", delta: { text: "Hi" } },
        { type: "message_delta", delta: {}, usage: { output_tokens: 5 } },
      ]);
    if (hostname === "api.openai.com")
      return sse([
        { choices: [{ delta: { content: "Hi" } }] },
        { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } },
      ]);
    return sse([
      {
        candidates: [
          {
            content: { parts: [{ text: "hm", thought: true }, { text: "Hi" }] },
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 2,
          thoughtsTokenCount: 3,
        },
      },
    ]);
  };
});
after(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV)
    if (realEnv[k] !== undefined) process.env[k] = realEnv[k];
});
beforeEach(async () => {
  world.lists = {
    "api.anthropic.com": [
      claude("claude-opus-5-6"),
      claude("claude-opus-5-5"),
      claude("claude-sonnet-5-6"),
    ],
    "api.openai.com": [
      { id: "gpt-6-luna", created: 1_780_000_000 },
      { id: "gpt-6-sol", created: 1_780_000_000 },
      { id: "gpt-4.1", created: 1_700_000_000 },
      { id: "gpt-6-sol-2026-05-01", created: 1_780_000_000 },
      { id: "gpt-image-2", created: 1_790_000_000 },
      { id: "gpt-old", created: 1, shutdown_date: "2026-01-01" },
    ],
    "generativelanguage.googleapis.com": [
      {
        name: "models/gemini-3.5-flash-lite",
        displayName: "Flash-Lite",
        supportedGenerationMethods: ["generateContent"],
        thinking: true,
        outputTokenLimit: 4_000,
      },
      { name: "models/embed", supportedGenerationMethods: ["embedContent"] },
      ...["gemini-nano-banana-3", "gemini-transcribe-1"].map((id) => ({
        name: `models/${id}`,
        supportedGenerationMethods: ["generateContent"],
      })),
    ],
  };
  world.sent = [];
  world.gone = new Set();
  hq = await startServer();
  // Postgres keeps its rows between tests, unlike a fresh SQLite file.
  for (const table of ["ai_model_lists", "ai_model_choices", "vault_secrets"])
    await hq.db.exec(`DELETE FROM ${table}`);
});
afterEach(() => hq.close());

const api = async (method, path, as, body) => {
  const res = await hq.call(method, path, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const addKey = (provider) =>
  api("POST", "/vault/secrets", "ana", {
    handle: `vault://${provider}`,
    provider,
    secretValue: "secret-key",
  });
const removeKey = (provider) =>
  api("DELETE", `/vault/secrets?handle=vault://${provider}`, "ana");
const settings = (as = "ana") => api("GET", "/ai/models", as);
const pick = (as, body) => api("PUT", "/ai/models/choice", as, body);
const ask = (body = {}) =>
  api("POST", "/ai/complete", "ana", { prompt: "Hello", ...body });
const provider = async (id) =>
  (await settings()).providers.find((p) => p.id === id);
const agent = async (id, memberIds) => {
  await hq.db.exec("DELETE FROM agents WHERE id = ?", [id]);
  await hq.db.exec(
    `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json)
     VALUES (?, ?, ?, 'x', ?, ?)`,
    [
      id,
      `@${id}-handle`,
      id,
      memberIds ? 1 : 0,
      JSON.stringify(memberIds ?? []),
    ],
  );
};

test("adding a key finds its models, and removing it forgets them", async () => {
  hq.server.modelCatalog.start();
  await addKey("anthropic");
  await addKey("openai");
  await addKey("google");
  await hq.server.modelCatalog.sync();

  const ids = async (id) => (await provider(id)).models.map((m) => m.id);
  assert.deepEqual(await ids("anthropic"), [
    "claude-opus-5-6",
    "claude-opus-5-5",
    "claude-sonnet-5-6",
  ]);
  // No images, no model already shut down, no dated copy.
  assert.deepEqual(await ids("openai"), ["gpt-6-luna", "gpt-6-sol", "gpt-4.1"]);
  assert.deepEqual(await ids("google"), ["gemini-3.5-flash-lite"]);

  await removeKey("openai");
  await hq.server.modelCatalog.sync();
  assert.equal((await provider("openai")).connected, false);
  assert.deepEqual(await ids("openai"), []);
});

test("a picked model is used, and replaced by a relative once it is gone", async () => {
  await addKey("anthropic");
  await hq.server.modelCatalog.sync();
  await pick("ana", { provider: "anthropic", model: "claude-sonnet-5-6" });
  assert.equal((await ask()).model, "claude-sonnet-5-6");

  world.lists["api.anthropic.com"] = [
    claude("claude-opus-5-6"),
    claude("claude-sonnet-5-7"),
  ];
  world.gone.add("claude-sonnet-5-6");
  // Retired between daily checks: the failed call itself finds the replacement.
  assert.equal((await ask()).model, "claude-sonnet-5-7");
  const after = await provider("anthropic");
  assert.equal(after.missing, true);
  assert.equal(after.picked.id, "claude-sonnet-5-6");
  assert.equal(after.using.id, "claude-sonnet-5-7");

  await pick("ana", { provider: "anthropic", model: null });
  assert.equal((await ask()).model, "claude-opus-5-6");
});

test("a search goes to a model that can search, also when the first one is gone", async () => {
  await addKey("anthropic");
  await addKey("openai");
  await hq.server.modelCatalog.sync();
  const gateway = new ModelGatewayService(
    hq.db,
    null,
    null,
    hq.server.modelCatalog,
  );
  const request = {
    prompt: "What do they have?",
    picks: [await hq.server.modelCatalog.find("openai", "gpt-6-sol")],
    searches: 3,
  };
  world.lists["api.anthropic.com"] = [claude("claude-sonnet-5-6")];
  world.gone.add("claude-opus-5-6");
  assert.equal((await gateway.complete(request)).model, "claude-sonnet-5-6");
  assert.ok(world.sent.every((s) => s.hostname === "api.anthropic.com"));
  // The pick is still for everything that needs no search.
  const usual = await gateway.complete({ ...request, searches: 0 });
  assert.equal(usual.model, "gpt-6-sol");
});

test("a search is never sent to a model that cannot search", async () => {
  await addKey("anthropic");
  await addKey("openai");
  await hq.server.modelCatalog.sync();
  world.gone.add("claude-opus-5-6");
  const gateway = new ModelGatewayService(hq.db, null, null, {
    ...hq.server.modelCatalog,
    // The account is taken away while HQ looks for another model.
    refresh: () => removeKey("anthropic"),
  });
  const request = { prompt: "What do they have?", searches: 3 };
  await assert.rejects(gateway.complete(request), /404/);
  assert.match((await gateway.complete(request)).reason, /needs an Anthropic/);
  assert.equal(world.sent.length, 1);
});

test("a model named by the caller is never swapped", async () => {
  await addKey("anthropic");
  world.gone.add("claude-x");
  const res = await hq.call("POST", "/ai/complete", {
    as: "ana",
    body: { prompt: "Hello", model: "claude-x" },
  });
  assert.equal(res.status, 400);
  assert.equal(world.sent.length, 1);

  // Its provider is not connected, so it is refused and not swapped.
  const other = await hq.call("POST", "/ai/complete", {
    as: "ana",
    body: { prompt: "Hello", model: "gpt-6-luna" },
  });
  assert.match(other.body.error, /No connected AI account/);
  await removeKey("anthropic");
  await addKey("openai");
  assert.equal((await ask({ model: "ft:mine" })).model, "ft:mine");
});

test("an agent can have its own model, by id or handle", async () => {
  await agent("scout");
  await addKey("anthropic");
  await addKey("openai");
  await hq.server.modelCatalog.sync();
  await pick("ana", {
    agentId: "scout",
    provider: "openai",
    model: "gpt-6-sol",
  });
  for (const agentId of ["scout", "scout-handle"])
    assert.equal((await ask({ agentId })).model, "gpt-6-sol");
  // Chat names a provider for every Claude and Codex agent. The pick still wins.
  assert.equal(
    (await ask({ agentId: "scout", provider: "anthropic" })).model,
    "gpt-6-sol",
  );
  assert.equal((await ask()).model, "claude-opus-5-6");

  // Without that key the agent keeps working on what is left.
  await removeKey("openai");
  assert.equal((await ask({ agentId: "scout" })).model, "claude-opus-5-6");
});

test("a private agent's model stays private", async () => {
  await agent("quiet", ["ana"]);
  await addKey("anthropic");
  await hq.server.modelCatalog.sync();
  const body = {
    agentId: "quiet",
    provider: "anthropic",
    model: "claude-opus-5-5",
  };
  await pick("ana", body);
  assert.ok((await settings("ana")).agents.quiet);
  assert.equal((await settings("ben")).agents.quiet, undefined);
  const refused = await hq.call("PUT", "/ai/models/choice", {
    as: "ben",
    body,
  });
  assert.equal(refused.status, 404);
  for (const agentId of ["quiet", "quiet-handle"]) {
    const res = await hq.call("POST", "/ai/complete", {
      as: "ben",
      body: { prompt: "Hello", agentId },
    });
    assert.equal(res.status, 404);
  }
  assert.equal((await hq.call("GET", "/ai/models")).status, 401);
});

test("a failed check keeps the last list and says why", async () => {
  await addKey("anthropic");
  await hq.server.modelCatalog.sync();
  world.lists["api.anthropic.com"] = 401;
  await api("POST", "/ai/models/refresh", "ana");
  const now = await provider("anthropic");
  assert.equal(now.models.length, 3);
  assert.match(now.error, /did not accept the key/);
});

test("each model is asked only for what it supports", async () => {
  for (const id of ["anthropic", "openai", "google"]) await addKey(id);
  world.lists["api.anthropic.com"].push(
    claude("claude-plain", { capabilities: null, max_tokens: 500 }),
  );
  await hq.server.modelCatalog.sync();
  const sent = async (body) => {
    await ask(body);
    return world.sent.at(-1).body;
  };

  const opus = await sent({ model: "claude-opus-5-6" });
  assert.deepEqual(opus.output_config, { effort: "low" });
  assert.equal(opus.max_tokens, 8_700);
  assert.equal(opus.fallbacks, "default");
  const plain = await sent({ model: "claude-plain" });
  assert.equal(plain.output_config, undefined);
  assert.equal(plain.fallbacks, undefined);
  assert.equal(plain.max_tokens, 500);
  const luna = await sent({ model: "gpt-6-luna" });
  assert.equal(luna.max_tokens, undefined);
  assert.equal(luna.reasoning_effort, "low");
  assert.equal(
    (await sent({ model: "gpt-6-sol" })).reasoning_effort,
    undefined,
  );
  const older = await sent({ model: "gpt-4.1", maxTokens: 40_000 });
  assert.equal(older.max_completion_tokens, 32_768);
  const gemini = await sent({ provider: "google" });
  assert.equal(gemini.generationConfig.maxOutputTokens, 4_000);

  const reply = await ask({ provider: "google" });
  assert.equal(reply.text, "Hi");
  assert.equal(reply.outputTokens, 5);
});

test("a model without a known price is counted, not guessed", async () => {
  await addKey("anthropic");
  await hq.db.exec("DELETE FROM ai_usage_log");
  assert.equal((await ask({ model: "claude-new" })).costUsd, null);
  await ask({ model: "claude-opus-5-6" });
  const usage = await api("GET", "/ai/usage", "ana");
  assert.equal(usage.calls, 2);
  assert.equal(usage.unpricedCalls, 1);
});

test("HQ's own pick avoids previews and models on the way out", () => {
  const { standard } = providerById("google");
  const model = (id, extra) => ({ ...standard, id, ...extra });
  const using = (models, picked = null) =>
    chooseModel({ standard, models, picked }).model.id;

  assert.equal(using([]), standard.id);
  // A newer version alone changes nothing.
  assert.equal(using([model("gemini-9-flash-lite"), standard]), standard.id);
  assert.equal(
    using([
      model("gemini-3.9-flash-lite"),
      model("gemini-3.10-flash-lite"),
      model("gemini-4-flash-lite", { preview: true }),
      model(standard.id, { retiring: true }),
    ]),
    "gemini-3.10-flash-lite",
  );
  // Still there but retiring: a person's pick stands until it is gone.
  const old = model("gemini-3-pro", { family: "gemini-pro", retiring: true });
  assert.equal(using([standard, old], old), old.id);
});

test("a key that cannot be sent is never written to the log", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  await api("POST", "/vault/secrets", "ana", {
    handle: "vault://anthropic",
    provider: "anthropic",
    secretValue: "secret\nkey",
  });
  await hq.server.modelCatalog.sync();
  assert.ok(logged.mock.callCount() > 0);
  assert.doesNotMatch(
    logged.mock.calls.map((c) => c.arguments.join(" ")).join(" "),
    /secret/,
  );
  assert.match((await provider("anthropic")).error, /could not be reached/);
});

test("every provider takes a prompt in parts and pictures", () => {
  const asked = (id) =>
    JSON.stringify(
      providerById(id).request({
        apiKey: "k",
        model: providerById(id).standard,
        prompt: ["First part", "Second part"],
        images: [{ mimeType: "image/png", base64: "QUJD" }],
        maxTokens: 100,
      }).body,
    );
  for (const id of ["anthropic", "openai", "google"]) {
    assert.match(asked(id), /First part/);
    assert.match(asked(id), /Second part/);
    assert.match(asked(id), /QUJD/);
  }
  // OpenAI can use a request again up to the end of a message.
  assert.deepEqual(
    providerById("openai")
      .request({
        apiKey: "k",
        model: providerById("openai").standard,
        prompt: ["a", "b"],
        maxTokens: 100,
      })
      .body.messages.map((m) => m.content),
    ["a", "b"],
  );
  // Only the end is marked, so that the next request can start with all of it.
  const { content } = providerById("anthropic").request({
    apiKey: "k",
    model: providerById("anthropic").standard,
    prompt: ["a", "b"],
    maxTokens: 100,
  }).body.messages[0];
  assert.deepEqual(
    content.map((c) => Boolean(c.cache_control)),
    [false, true],
  );
});

test("text kept from an earlier request has its own price, and a search costs a cent", () => {
  const more = { cacheRead: 1_000_000, searches: 2 };
  // A tenth, unless the provider asks something else.
  assert.equal(costOf("claude-opus-4-8", 0, 0, more).toFixed(4), "0.5200");
  assert.equal(costOf("claude-opus-5-6", 0, 0, more).toFixed(4), "0.2200");
  assert.equal(costOf("claude-opus-5-6", 0, 0, { cacheWritten: 1_000_000 }), 5);
});

test("a limit counts a model without a price as a dear one, kept text included", () => {
  assert.equal(cautiousCostOf(100_000, 10_000), 1.5);
  assert.equal(cautiousCostOf(0, 0, { cacheRead: 1_000_000 }), 1);
});

test("kept text is taken out of the count of new text", () => {
  const openai = providerById("openai").read({
    choices: [],
    usage: {
      prompt_tokens: 1_000,
      completion_tokens: 5,
      prompt_tokens_details: { cached_tokens: 700, cache_write_tokens: 200 },
    },
  });
  assert.deepEqual(
    [openai.inputTokens, openai.cacheRead, openai.cacheWritten],
    [100, 700, 200],
  );
  const google = providerById("google").read({
    usageMetadata: { promptTokenCount: 1_000, cachedContentTokenCount: 900 },
  });
  assert.deepEqual([google.inputTokens, google.cacheRead], [100, 900]);
});
