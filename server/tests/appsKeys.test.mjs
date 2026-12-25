import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";

/* What Apps says of a key is what the key does: one that works shows as connected, one
   that stopped says so, and either way an admin can put in another. */

const HOSTS = {
  anthropic: "api.anthropic.com",
  openai: "api.openai.com",
  google: "generativelanguage.googleapis.com",
};
const ENV = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
];
const realEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;
/** Stands in for the AI companies. What a host has here, it answers with. */
const outside = { lists: {}, answers: {}, listed: 0 };
let hq;

const google400 = () =>
  Response.json(
    {
      error: {
        message: "API key not valid.",
        details: [{ reason: "API_KEY_INVALID" }],
      },
    },
    { status: 400 },
  );
const says = (status) => () =>
  Response.json({ error: { message: "No, sk-ab***yz" } }, { status });

before(() => {
  for (const k of ENV) delete process.env[k];
  globalThis.fetch = async (url, init) => {
    const { hostname } = new URL(url);
    if (hostname === "127.0.0.1") return realFetch(url, init);
    new Headers(init?.headers); // Refuses a broken key, as the real one does.
    const isList = !init?.method;
    if (isList) outside.listed += 1;
    const special = (isList ? outside.lists : outside.answers)[hostname];
    if (special) return special();
    if (isList)
      return Response.json({
        data: [{ id: "claude-opus-5-6" }, { id: "gpt-6-luna" }],
        models: [
          {
            name: "models/gemini-3.5-flash-lite",
            supportedGenerationMethods: ["generateContent"],
          },
        ],
      });
    return new Response(
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Hi" } }] })}\n\n`,
    );
  };
});
after(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV)
    if (realEnv[k] !== undefined) process.env[k] = realEnv[k];
});
beforeEach(async () => {
  Object.assign(outside, { lists: {}, answers: {}, listed: 0 });
  hq = await startServer();
  // Postgres keeps its rows between tests, unlike a fresh SQLite file.
  for (const table of ["vault_secrets", "ai_model_lists", "messages"])
    await hq.db.exec(`DELETE FROM ${table}`);
});
afterEach(async () => {
  for (const k of ENV) delete process.env[k];
  await hq.close();
});

const call = async (method, path, body, status = 200) => {
  const res = await hq.call(method, path, { as: "ana", body });
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const connect = (id, secret = "good-key") =>
  call("POST", `/apps/${id}/connections`, { secret });
const connection = async (id) => {
  const { apps } = await call("GET", "/apps");
  return apps.find((a) => a.id === id).connections[0];
};
const sync = () => hq.server.modelCatalog.sync();
const keyInUse = async () =>
  (await hq.server.modelCatalog.choose({}))?.apiKey ?? null;
const complete = (provider, status) =>
  call("POST", "/ai/complete", { prompt: "Hello", provider }, status);

test("a key that may not list models is connected, because it answers", async () => {
  for (const [id, host] of Object.entries(HOSTS)) {
    outside.lists[host] = says(403);
    await connect(id);
    await sync();
    const { status, note } = await connection(id);
    assert.deepEqual({ status, note }, { status: "on", note: null }, id);
    const { providers } = await call("GET", "/ai/models");
    // Settings still says why there is nothing to pick from.
    assert.equal(
      providers.find((p) => p.id === id).error,
      "The key may not list models",
    );
  }
  assert.equal((await complete("openai")).text, "Hi");
});

test("a key with a character that cannot be sent never takes the place of a good one", async () => {
  for (const id of Object.keys(HOSTS)) {
    await connect(id);
    // Shortened by a console, with an invisible character, and with a space.
    for (const secret of ["sk-ant\u2026abcd", "\u200bsk-abcd", "sk abcd"]) {
      const path = `/apps/${id}/connections/key`;
      const { error } = await call("PATCH", path, { secret }, 400);
      assert.match(error, /character that cannot be sent. Copy it again/);
    }
  }
  assert.equal(await keyInUse(), "good-key");
});

test("a key that is refused during an answer shows in Apps right away", async () => {
  for (const [id, refuse] of [
    ["anthropic", says(401)],
    ["openai", says(401)],
    ["google", google400],
  ]) {
    await connect(id);
    await sync();
    assert.equal((await connection(id)).status, "on");

    const ben = await hq.listen("ben");
    outside.lists[HOSTS[id]] = refuse;
    outside.answers[HOSTS[id]] = refuse;
    const { error } = await complete(id, 400);
    assert.match(error, /did not accept its key .* put in a new one in Apps/);
    assert.doesNotMatch(error, /sk-ab/);
    await ben.until(/models_changed/);
    // The pages that wait for an account look again when they hear this.
    assert.match(await ben.stop(), /models_changed/);
    const { status, note } = await connection(id);
    assert.equal(status, "broken");
    assert.match(note, /no longer accepts its API key. Put in a new one/);

    // Agents go on asking. That is known now, so nobody has to load it again.
    const { listed } = outside;
    const later = await hq.listen("ben");
    for (let i = 0; i < 3; i += 1) await complete(id, 400);
    await hq.server.modelCatalog.recheck(id);
    assert.equal(outside.listed, listed);
    assert.doesNotMatch(await later.stop(), /models_changed/);
  }
});

test("a key that may not do one thing is not checked again, nor called refused", async () => {
  await connect("openai");
  await sync();
  outside.listed = 0;
  outside.answers[HOSTS.openai] = says(403);
  const { error } = await complete("openai", 400);
  assert.match(error, /OpenAI does not let its key do this \(403\)/);
  assert.doesNotMatch(error, /sk-ab/);
  await sync();
  assert.equal(outside.listed, 0);
  assert.equal((await connection("openai")).status, "on");
});

test("an answer that failed for its key asks for another one, others do not", async () => {
  await hq.db.exec(
    `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json)
     VALUES ('scout', '@scout', 'scout', 'Claude Code', 0, '[]')
     ON CONFLICT(id) DO UPDATE SET is_private = 0`,
  );
  await connect("anthropic");
  const message = { id: "m1", text: "@scout hello" };
  await call("POST", "/messages", { threadKey: "bugs", message });
  const needsAi = async (answer) => {
    outside.answers[HOSTS.anthropic] = answer;
    const res = await fetch(`${hq.base}/agents/scout/answer`, {
      method: "POST",
      headers: { Authorization: `Bearer ${hq.tokens.ana}` },
      body: JSON.stringify({ threadKey: "bugs", messageId: "m1" }),
    });
    const last = JSON.parse((await res.text()).trim().split("\n").at(-1));
    assert.ok(last.error);
    return last.needsAi;
  };
  assert.equal(await needsAi(says(401)), true);
  assert.equal(await needsAi(says(403)), false);
  assert.equal(await needsAi(says(529)), false);
});

test("a refused key that the server was started with is replaced there", async () => {
  process.env.ANTHROPIC_API_KEY = "from-the-server";
  await sync();
  outside.lists[HOSTS.anthropic] = says(401);
  outside.answers[HOSTS.anthropic] = says(401);
  const { error } = await complete("anthropic", 400);
  assert.match(error, /set where HQ's server is started/);
  assert.doesNotMatch(error, /in Apps/);
  await hq.server.modelCatalog.refresh("anthropic");
  const { fixed, status, note } = await connection("anthropic");
  assert.deepEqual({ fixed, status }, { fixed: true, status: "broken" });
  assert.match(
    note,
    /that HQ's server is started with. Put in a new one there/,
  );
});

test("a key that was just put in is not judged by the one before it", async () => {
  await connect("anthropic");
  await sync();
  outside.lists[HOSTS.anthropic] = says(401);
  await hq.server.modelCatalog.refresh("anthropic");
  assert.equal((await connection("anthropic")).status, "broken");
  // Whoever saved it reads the list again before HQ has fetched the models with it.
  let answerNow;
  const wait = new Promise((resolve) => {
    answerNow = resolve;
  });
  let asked = 0;
  outside.lists[HOSTS.anthropic] = async () => {
    asked += 1;
    if (asked > 1) await wait;
    return Response.json({ data: [{ id: "claude-opus-5-6" }] });
  };
  const path = "/apps/anthropic/connections/key";
  await call("PATCH", path, { secret: "good-again" });
  assert.equal((await connection("anthropic")).status, "on");
  answerNow();
  await sync();
  assert.equal((await connection("anthropic")).status, "on");
});

test("a database that is away for a moment does not make a good key unreadable", async (t) => {
  t.mock.method(console, "error", () => {});
  await connect("anthropic");
  const { queryOne } = hq.db;
  t.mock.method(hq.db, "queryOne", (sql, ...more) => {
    if (sql.includes("FROM vault_secrets"))
      throw new Error("Connection terminated unexpectedly");
    return queryOne.call(hq.db, sql, ...more);
  });
  // Every open HQ keeps the list it has then.
  for (const path of ["/apps", "/blobs/status"])
    await call("GET", path, undefined, 503);
  t.mock.restoreAll();
  assert.equal((await connection("anthropic")).status, "on");
});

test("a saved key that cannot be read hides no other app, and can be replaced or removed", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  /** As after the vault's own key changed. */
  const damage = () =>
    hq.db.exec("UPDATE vault_secrets SET auth_tag_b64 = ?", [
      Buffer.alloc(16).toString("base64"),
    ]);
  await connect("anthropic");
  await damage();
  const { apps } = await call("GET", "/apps");
  assert.ok(apps.length > 5);
  const { id, status, note } = await connection("anthropic");
  assert.equal(status, "broken");
  assert.equal(note, "HQ cannot read its saved key. Put it in again.");
  assert.match(logged.mock.calls[0].arguments.join(" "), /\[apps\] anthropic/);

  const path = `/apps/anthropic/connections/${id}`;
  await call("PATCH", path, { secret: "typed-again" });
  assert.equal((await connection("anthropic")).status, "on");
  assert.equal(await keyInUse(), "typed-again");

  await damage();
  await call("DELETE", path);
  assert.equal(await connection("anthropic"), undefined);
  assert.equal(await keyInUse(), null);
});
