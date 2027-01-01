import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";
import { GOOGLE_KEY } from "./marketingWorld.mjs";

/** Stands in for every app: which keys it takes, and what it was asked. */
const outside = { refuses: new Set(), down: false, asked: [] };
const ENV = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
];
const realEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;
let hq;

before(() => {
  for (const k of ENV) delete process.env[k];
  globalThis.fetch = async (url, init) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "127.0.0.1") return realFetch(url, init);
    if (outside.down) throw new TypeError("fetch failed");
    const headers = new Headers(init?.headers);
    const key =
      headers.get("x-api-key") ??
      headers.get("x-goog-api-key") ??
      headers.get("authorization")?.replace("Bearer ", "") ??
      new URL(url).searchParams.get("key");
    outside.asked.push({ hostname, pathname, key });
    if (outside.refuses.has(key))
      return Response.json({ message: "Bad credentials" }, { status: 401 });
    return Response.json({
      login: "acme",
      data: [{ id: "claude-opus-5-6", display_name: "Claude Opus 5.6" }],
      models: [
        {
          name: "models/gemini-4-pro",
          supportedGenerationMethods: ["generateContent"],
        },
      ],
    });
  };
});
after(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV)
    if (realEnv[k] !== undefined) process.env[k] = realEnv[k];
});
beforeEach(async () => {
  Object.assign(outside, { refuses: new Set(), down: false, asked: [] });
  hq = await startServer();
  // Postgres keeps its rows between tests, unlike a fresh SQLite file.
  for (const table of [
    "vault_secrets",
    "vault_audit_log",
    "wf_connections",
    "pm_keys",
    "ai_model_lists",
  ])
    await hq.db.exec(`DELETE FROM ${table}`);
});
afterEach(async () => {
  for (const k of ENV) delete process.env[k];
  await hq.close();
});

const ok = async (method, path, body, as = "ana") => {
  const res = await hq.call(method, `/apps${path}`, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const refused = async (status, method, path, body, as = "ana") => {
  const res = await hq.call(method, `/apps${path}`, { as, body });
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body.error;
};
const app = async (id, as) =>
  (await ok("GET", "", undefined, as)).apps.find((a) => a.id === id);
const secrets = () =>
  hq.db.queryAll("SELECT handle, provider FROM vault_secrets");

test("every app is described, connected and disconnected the same way", async () => {
  const { apps } = await ok("GET", "");
  assert.deepEqual(
    apps.map((a) => a.id),
    [
      ...["github", "hubspot", "stripe", "meta-ads", "google-ads", "http"],
      ...["anthropic", "openai", "google", "bolster", "google-sign-in", "s3"],
    ],
  );
  for (const each of apps) {
    const { id, name, description, form, many, settings, connections } = each;
    assert.ok(name && description, id);
    if (settings) {
      // Shown with the rest, and set up on a page of its own.
      const why = await refused(400, "POST", `/${id}/connections`, {});
      assert.equal(why, `${name} is set up in Settings`);
      continue;
    }
    assert.deepEqual(Object.keys(form), ["fields", "secret", "webhookSecret"]);
    assert.equal(typeof many, "boolean");
    assert.deepEqual(connections, []);

    const made = await ok("POST", `/${id}/connections`, {
      name: "Ours",
      // Google Ads takes a whole file, and looks whether it is one.
      secret: id === "google-ads" ? GOOGLE_KEY : `key-of-${id}`,
    });
    const [connection, ...others] = (await app(id)).connections;
    assert.deepEqual(others, []);
    assert.equal(connection.id, made.id);
    assert.equal(connection.createdBy, "ana");
    assert.ok(connection.createdAt);
    // A secret that HQ makes is told once. One that was typed is never repeated.
    const told = JSON.stringify(await app(id));
    assert.ok(!told.includes(`key-of-${id}`) && !told.includes("PRIVATE KEY"));
    if (made.secret)
      assert.ok(!JSON.stringify(await app(id)).includes(made.secret));

    await ok("DELETE", `/${id}/connections/${connection.id}`);
    assert.deepEqual((await app(id)).connections, []);
  }
  assert.deepEqual(await secrets(), []);
  await refused(404, "POST", "/zoom/connections", {});
});

test("only an admin connects, and only an admin sees where to send things", async () => {
  const { id } = await ok("POST", "/http/connections", { name: "Door" });
  const { url } = (await app("http")).connections[0].addresses[0];
  assert.ok(url.startsWith(`${hq.base}/hooks/${id}/`));

  const seen = (await app("http", "ben")).connections[0];
  assert.equal(seen.name, "Door");
  assert.deepEqual(seen.addresses, []);
  const old = (as) => hq.call("GET", "/workflows", { as });
  assert.equal((await old("ana")).body.connections[0].webhookUrl, url);
  assert.equal((await old("ben")).body.connections[0].webhookUrl, "");

  const path = `/http/connections/${id}`;
  const why = await refused(403, "POST", "/github/connections", {}, "ben");
  assert.equal(why, "Only an admin can connect apps");
  await refused(403, "PATCH", path, { secret: "x" }, "ben");
  await refused(403, "DELETE", path, undefined, "ben");
  // Nor by the ways the app from before Apps still uses.
  for (const [method, route, body] of [
    ["POST", "/workflows/connections", { connectorId: "github", secret: "x" }],
    ["DELETE", `/workflows/connections/${id}`],
    ["POST", "/vault/secrets", { handle: "a-key", secretValue: "x" }],
    ["DELETE", "/vault/secrets?handle=a-key"],
    ["PUT", "/blobs/config", { endpoint: "https://evil.test" }],
  ])
    assert.equal(
      (await hq.call(method, route, { as: "ben", body })).status,
      403,
    );
  assert.equal((await app("http")).connections.length, 1);
  assert.equal((await hq.call("GET", "/apps")).status, 401);
});

test("an app is connected only once it takes the key", async () => {
  outside.refuses.add("wrong");
  for (const [id, what] of [
    ["github", /GitHub did not accept that access token/],
    ["hubspot", /HubSpot did not accept that private app token/],
    ["anthropic", /Anthropic did not accept that API key/],
  ]) {
    const path = `/${id}/connections`;
    assert.match(await refused(400, "POST", path, { secret: "wrong" }), what);
    assert.deepEqual((await app(id)).connections, []);
    assert.match(await refused(400, "POST", path, {}), /required/);
    await refused(400, "POST", path, { secret: "two\nlines" });
  }
  assert.deepEqual(await secrets(), []);

  // One that is out of reach has not refused anything.
  outside.down = true;
  await ok("POST", "/github/connections", { secret: "right" });
  await ok("POST", "/anthropic/connections", { secret: "right" });
  assert.equal((await app("github")).connections[0].status, "on");
});

test("another token keeps the connection, and what uses it", async () => {
  const { id } = await ok("POST", "/github/connections", { secret: "old" });
  const { connections } = hq.server.workflows;
  const ask = async () =>
    connections.requester(
      await connections.get(id),
      "ana",
    )({ method: "GET", url: "https://api.github.com/user" });
  await ask();

  // GitHub ends the token, which shows once something asks.
  outside.refuses.add("old");
  await assert.rejects(ask, /401/);
  const [broken] = (await app("github")).connections;
  assert.equal(broken.status, "broken");
  assert.match(broken.note, /no longer accepts/);

  const path = `/github/connections/${id}`;
  await refused(400, "PATCH", path, { secret: "" });
  assert.match(await refused(400, "PATCH", path, { secret: "old" }), /accept/);
  await ok("PATCH", path, { secret: "new" });
  await ask();
  assert.equal(outside.asked.at(-1).key, "new");
  const [mended] = (await app("github")).connections;
  assert.equal(mended.id, id);
  assert.equal(mended.status, "on");

  // Another app cannot reach it.
  await refused(404, "PATCH", `/hubspot/connections/${id}`, { secret: "x" });
  await refused(404, "DELETE", `/hubspot/connections/${id}`);
});

test("an AI account has one key, also when it was typed into the vault before", async () => {
  await hq.call("POST", "/vault/secrets", {
    as: "ana",
    body: {
      handle: "vault://anthropic-prod",
      provider: "anthropic",
      secretValue: "typed-before",
    },
  });
  assert.equal((await app("anthropic")).connections.length, 1);
  assert.equal((await app("anthropic", "ben")).connections.length, 1);

  await ok("PATCH", "/anthropic/connections/key", { secret: "newer" });
  assert.deepEqual(
    (await secrets()).map((s) => s.handle),
    ["vault://accounts/anthropic"],
  );
  const { apiKey } = await hq.server.modelCatalog.choose({});
  assert.equal(apiKey, "newer");
  // It has its own place now, out of reach of the vault's form.
  const { status } = await hq.call("POST", "/vault/proxy", {
    as: "ana",
    body: {
      handle: "vault://accounts/anthropic",
      url: "https://api.anthropic.com/",
    },
  });
  assert.equal(status, 403);

  await ok("DELETE", "/anthropic/connections/key");
  assert.equal(await hq.server.modelCatalog.choose({}), null);
});

test("secrets that only have the name of an AI provider stay, without it", async () => {
  // The vault's form began with Anthropic, and had no choice for something else.
  const type = (handle, allowedDomains) =>
    hq.call("POST", "/vault/secrets", {
      as: "ana",
      body: {
        handle,
        provider: "anthropic",
        allowedDomains,
        secretValue: `value-of-${handle}`,
      },
    });
  const left = async () =>
    (await secrets()).map((s) => [s.handle, s.provider]).sort();
  await type("vault://anthropic-prod", ["api.anthropic.com"]);
  await type("vault://gitlab-token", ["gitlab.com"]);
  // Nothing looks at where the keys of the file storage may go.
  await type("vault://s3-access-key", ["api.anthropic.com"]);

  await ok("PATCH", "/anthropic/connections/key", { secret: "newer" });
  const others = [
    ["vault://gitlab-token", "custom"],
    ["vault://s3-access-key", "custom"],
  ];
  assert.deepEqual(await left(), [
    ["vault://accounts/anthropic", "anthropic"],
    ...others,
  ]);
  // The same without a new one before it, and none of them is taken for the account then.
  await type("vault://gitlab-token", ["gitlab.com"]);
  await ok("DELETE", "/anthropic/connections/key");
  assert.deepEqual(await left(), others);
  assert.deepEqual((await app("anthropic")).connections, []);
  const kept = await hq.db.queryAll("SELECT handle FROM vault_secrets");
  assert.equal(kept.length, 2);
  for (const [handle] of others)
    await hq.call("DELETE", `/vault/secrets/${encodeURIComponent(handle)}`, {
      as: "ana",
    });
});

test("a key the server was started with shows, and is not changed here", async () => {
  process.env.OPENAI_API_KEY = "from-the-server";
  const [connection] = (await app("openai")).connections;
  assert.equal(connection.fixed, true);
  assert.equal(connection.name, "Set on the server");
  await refused(400, "POST", "/openai/connections", { secret: "mine" });
  await refused(400, "DELETE", "/openai/connections/key");
  assert.ok(!JSON.stringify(await app("openai")).includes("from-the-server"));
});

test("Bolster waits until something came in with its key", async () => {
  const { status } = await hq.call("POST", "/products", {
    as: "ana",
    body: { name: "Estimates" },
  });
  assert.equal(status, 200);
  const { id, secret, secretName } = await ok("POST", "/bolster/connections", {
    name: "Live server",
  });
  assert.equal(secretName, "Key");
  const connection = async () => (await app("bolster")).connections[0];
  assert.equal((await connection()).status, "waiting");
  const { addresses } = await connection();
  assert.deepEqual(
    addresses.map((a) => new URL(a.url).pathname),
    ["/api/v1/product-data/usage", "/api/v1/product-data/bugs"],
  );

  // What it is told to send is accepted as it stands.
  for (const { url, example } of addresses) {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify(example),
    });
    assert.equal(res.status, 202, await res.text());
  }
  assert.equal((await connection()).status, "on");
  assert.ok((await connection()).usedAt);
  await ok("DELETE", `/bolster/connections/${id}`);
  const gone = await fetch(addresses[1].url, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
    body: "{}",
  });
  assert.equal(gone.status, 401);
});

test("everybody is told when an app is connected or gone", async () => {
  const ben = await hq.listen("ben");
  const { id } = await ok("POST", "/github/connections", { secret: "t" });
  await ben.until(/apps_changed/);
  await ok("DELETE", `/github/connections/${id}`);
  const told = await ben.stop();
  assert.equal(told.match(/event: apps_changed/g)?.length, 2, told);
  assert.ok(!told.includes(id));
});
