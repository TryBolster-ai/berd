import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";

/** Stands in for every outside service. A test may have it `answer` in its own way. */
const outside = { answer: null, asked: [] };
const ENV = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "S3_BUCKET",
  "S3_REGION",
  "S3_ENDPOINT",
  "S3_PREFIX",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
];
const realEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;
let hq;

before(() => {
  globalThis.fetch = async (url, init) => {
    if (new URL(url).hostname === "127.0.0.1") return realFetch(url, init);
    outside.asked.push(String(url));
    return outside.answer?.(url, init) ?? Response.json({ data: [] });
  };
});
after(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV)
    if (realEnv[k] !== undefined) process.env[k] = realEnv[k];
});
beforeEach(async () => {
  for (const k of ENV) delete process.env[k];
  Object.assign(outside, { answer: null, asked: [] });
  hq = await startServer();
  // Postgres keeps its rows between tests, unlike a fresh SQLite file.
  for (const table of [
    "vault_secrets",
    "vault_audit_log",
    "wf_connections",
    "pm_keys",
    "ai_model_lists",
    "hq_mods",
  ])
    await hq.db.exec(`DELETE FROM ${table}`);
  await hq.db.exec("DELETE FROM workspace_meta WHERE key = 's3_config'");
});
afterEach(() => hq.close());

const ok = async (method, path, body, as = "ana") => {
  const res = await hq.call(method, path, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const refused = async (status, method, path, body) => {
  const res = await hq.call(method, path, { as: "ana", body });
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body.error;
};
const connect = (app, body) => ok("POST", `/apps/${app}/connections`, body);
const connectionsOf = async (id, as) =>
  (await ok("GET", "/apps", undefined, as)).apps.find((a) => a.id === id)
    .connections;
const handles = async () =>
  (await hq.db.queryAll("SELECT handle FROM vault_secrets ORDER BY handle"))
    .map((s) => s.handle)
    .filter((h) => h.startsWith("vault://workflows/"));
const answering = (status) => () =>
  Response.json({ message: "As told" }, { status });
/** What a workflow or a product manager does with a connection. */
const use = async (id) => {
  const { connections } = hq.server.workflows;
  const ask = connections.requester(await connections.get(id), "ana");
  return ask({ method: "GET", url: "https://api.github.com/user" }).catch(
    (err) => err,
  );
};

test("nobody but an admin can work out where a tool that cannot sign sends to", async () => {
  const { id } = await connect("http", { name: "Door" });
  const [{ addresses }] = await connectionsOf("http");
  const path = new URL(addresses[0].url).pathname.replace("/api/v1", "");
  assert.match(path, new RegExp(`^/hooks/${id}/[a-f0-9]{40}$`));
  const send = async (to) =>
    (await hq.call("POST", to, { body: { a: 1 } })).status;
  assert.equal(await send(path), 202);

  // Everybody sees the id. It used to be all there was to the address.
  const seen = [
    await ok("GET", "/apps", undefined, "ben"),
    await ok("GET", "/workflows", undefined, "ben"),
  ].map((it) => JSON.stringify(it));
  assert.ok(seen.every((text) => text.includes(id)));
  assert.ok(!seen.some((text) => text.includes(path.split("/").at(-1))));
  assert.equal(await send(`/hooks/${id}`), 401);
  assert.equal(await send(`/hooks/${id}/${"0".repeat(40)}`), 401);

  // One from before that has no token, and its tool goes on sending to the old address.
  await hq.db.exec("DELETE FROM vault_secrets WHERE handle = ?", [
    `vault://workflows/${id}/webhook`,
  ]);
  assert.equal(
    (await connectionsOf("http"))[0].addresses[0].url,
    `${hq.base}/hooks/${id}`,
  );
  assert.equal(await send(`/hooks/${id}`), 202);
  assert.equal(await send(path), 401);

  // GitHub signs what it sends, so its address is no secret and stays short.
  const github = await connect("github", { secret: "t" });
  assert.equal(
    (await connectionsOf("github"))[0].addresses[0].url,
    `${hq.base}/hooks/${github.id}`,
  );
  await ok("DELETE", `/apps/http/connections/${id}`);
  await ok("DELETE", `/apps/github/connections/${github.id}`);
  assert.deepEqual(await handles(), []);
});

test("an address that cannot be read any more hides nothing else", async () => {
  await connect("http", { name: "Lost" });
  await hq.db.exec("UPDATE vault_secrets SET auth_tag_b64 = ?", [
    Buffer.alloc(16).toString("base64"),
  ]);
  await connect("http", { name: "Fine" });
  const [lost, fine] = await connectionsOf("http");
  assert.equal(lost.status, "broken");
  assert.match(lost.note, /Connect it again/);
  assert.deepEqual(lost.addresses, []);
  assert.equal(fine.status, "on");
  const { connections } = await ok("GET", "/workflows");
  assert.equal(connections[0].webhookUrl, "");
  assert.match(connections[1].webhookUrl, /\/hooks\//);
});

test("everybody is told when a connection stops working or works again, once", async () => {
  const { id } = await connect("github", { secret: "t" });
  const ben = await hq.listen("ben");
  await use(id);
  outside.answer = answering(401);
  await use(id);
  await use(id);
  // Down is not refused.
  outside.answer = answering(500);
  await use(id);
  outside.answer = null;
  await use(id);
  await use(id);
  const told = await ben.stop();
  assert.equal(told.match(/event: apps_changed/g)?.length, 2, told);
});

test("everybody is told of the first data from Bolster, and of its keys", async () => {
  await ok("POST", "/products", { name: "Estimates" });
  const { secret } = await connect("bolster", {});
  const { url, example } = (await connectionsOf("bolster"))[0].addresses[1];
  const count = async (work) => {
    const ben = await hq.listen("ben");
    await work();
    return (await ben.stop()).match(/event: apps_changed/g)?.length ?? 0;
  };
  const send = () =>
    fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify(example),
    });
  assert.equal(await count(send), 1);
  assert.equal(await count(send), 0);
  // Made by the app from before Apps.
  assert.equal(
    await count(() => ok("POST", "/products/keys", { name: "Old app" })),
    1,
  );
  const made = (await connectionsOf("bolster")).at(-1);
  assert.equal(await count(() => ok("DELETE", `/products/keys/${made.id}`)), 1);
});

test("Bolster is told which products there are", async () => {
  const help = async () =>
    (await connectionsOf("bolster"))[0].addresses[0].help;
  await connect("bolster", {});
  const { products } = await ok("GET", "/products");
  assert.deepEqual(products, []);
  assert.match(await help(), /^week is a Monday/);
  await ok("POST", "/products", { name: "Schedule" });
  await ok("POST", "/products", { name: "Quotes" });
  assert.match(await help(), /^product is one of: schedule, quotes\. week is/);
});

test("a token that cannot be sent takes no other's place", async () => {
  const { id } = await connect("github", { secret: "good" });
  const path = `/apps/github/connections/${id}`;
  for (const secret of ["ghp_ab…cd", "ghp_\u200babcd", "ghp_ab\ncd"])
    assert.equal(
      await refused(400, "PATCH", path, { secret }),
      "The key has a character that cannot be sent. Copy it again.",
    );
  await use(id);
  // A header may have a space, and the secret of a webhook is never sent.
  await connect("http", { secret: "Token abc" });
  await connect("hubspot", { secret: "t", webhookSecret: "gehëim" });
  assert.equal(await refused(400, "PATCH", path, {}), "Enter the access token");
});

test("nothing is kept to check a token, and a tool that never answers is not waited for", async (t) => {
  // As the check does, only sooner.
  const { timeout } = AbortSignal;
  t.mock.method(AbortSignal, "timeout", (ms) => {
    assert.ok(ms <= 20_000);
    return timeout.call(AbortSignal, 40);
  });
  let during;
  outside.answer = (_, { signal }) =>
    new Promise((resolve, reject) => {
      void handles().then((h) => {
        during = h;
      });
      signal?.addEventListener("abort", () => reject(signal.reason));
      // Without a limit it would get this, and be refused.
      setTimeout(() => resolve(answering(401)()), 1_000).unref();
    });
  const { id } = await connect("hubspot", { secret: "t" });
  assert.deepEqual(during, []);
  assert.deepEqual(await handles(), [`vault://workflows/${id}`]);
});

test("a token that is put in while somebody disconnects is not left behind", async () => {
  const { id } = await connect("github", { secret: "old" });
  const path = `/apps/github/connections/${id}`;
  let letGo;
  const asked = new Promise((started) => {
    outside.answer = () =>
      new Promise((resolve) => {
        letGo = () => resolve(Response.json({}));
        started();
      });
  });
  const changing = hq.call("PATCH", path, {
    as: "ana",
    body: { secret: "new" },
  });
  await asked;
  await ok("DELETE", path);
  letGo();
  const { status, body } = await changing;
  assert.equal(status, 404);
  assert.equal(body.error, "That connection no longer exists");
  assert.deepEqual(await handles(), []);
});

test("competitors are not looked up, or paid for, without an account that can search", async () => {
  await connect("openai", { secret: "key" });
  await ok("POST", "/products", { name: "Schedule" });
  const [{ id }] = (await ok("GET", "/products")).products;
  // As setting it up does.
  await hq.db.exec(
    `INSERT INTO pm_routines (product_id, kind, enabled, time, timezone, next_at, last_note)
     VALUES (?, 'competitors', 1, '06:00', 'America/Edmonton', '2099-01-01', '')`,
    [id],
  );
  const look = async () => {
    outside.asked = [];
    await ok("POST", `/products/${id}/routines/competitors/run`, {});
    await hq.server.products.idle();
    const { last_note: note } = await hq.db.queryOne(
      "SELECT last_note FROM pm_routines WHERE product_id = ? AND kind = 'competitors'",
      [id],
    );
    return note;
  };
  assert.match(await look(), /An admin can connect Anthropic in Apps/);
  assert.deepEqual(outside.asked, []);

  await connect("anthropic", { secret: "key" });
  assert.doesNotMatch(await look(), /connect Anthropic/);
  assert.ok(outside.asked.length > 0);

  // Its key ended. OpenAI would still write the list of names, and be paid for it.
  outside.answer = (url) => url.includes("anthropic") && answering(401)();
  await hq.server.modelCatalog.refresh("anthropic");
  assert.match(await look(), /connect Anthropic/);
  assert.deepEqual(outside.asked, []);
});

test("a bucket and its keys are saved together, and one without keys says so", async () => {
  assert.deepEqual(await connectionsOf("s3"), []);
  const save = (body) => ok("PUT", "/blobs/config", body);
  const bucket = { bucket: "hq-files", region: "eu-west-1" };
  assert.equal((await save(bucket)).s3Configured, false);
  const [without] = await connectionsOf("s3");
  assert.equal(without.name, "hq-files");
  assert.equal(without.status, "broken");
  assert.match(without.note, /keys are missing/);

  // A bad key changes nothing, not even the bucket.
  await refused(400, "PUT", "/blobs/config", {
    bucket: "other",
    accessKeyId: "AKIA1",
    secretAccessKey: "ab…cd",
  });
  assert.equal((await connectionsOf("s3"))[0].name, "hq-files");
  assert.equal((await connectionsOf("s3"))[0].status, "broken");

  const status = await save({
    ...bucket,
    accessKeyId: " AKIA1 ",
    secretAccessKey: "s3-secret",
  });
  assert.equal(status.s3Configured, true);
  assert.equal(status.fixed, false);
  assert.ok(!JSON.stringify(status).includes("s3-secret"));
  const [whole] = await connectionsOf("s3");
  assert.equal(whole.status, "on");
  assert.equal(whole.fixed, false);

  // The app from before sends no keys, and those that are there stay.
  assert.equal((await save({ bucket: "moved" })).s3Configured, true);
});

test("keys of the bucket that cannot be read any more can be put in again", async () => {
  const keys = { accessKeyId: "AKIA1", secretAccessKey: "s3-secret" };
  const save = (body) => ok("PUT", "/blobs/config", { bucket: "b", ...body });
  await save(keys);
  await hq.db.exec(
    "UPDATE vault_secrets SET auth_tag_b64 = ? WHERE handle LIKE 'vault://s3-%'",
    [Buffer.alloc(16).toString("base64")],
  );
  const [broken] = await connectionsOf("s3");
  assert.equal(broken.status, "broken");
  assert.match(broken.note, /cannot read its saved keys.* Put both in again/);
  const status = await ok("GET", "/blobs/status");
  assert.equal(status.bucket, "b");
  assert.equal(status.keysUnreadable, true);
  // It would be lost on a disk that does not last, so it is not taken.
  const upload = { filename: "a.txt", contentText: "A" };
  assert.notEqual(
    (await hq.call("POST", "/blobs", { as: "ana", body: upload })).status,
    200,
  );
  // One of the two is not enough, and says so instead of failing.
  assert.equal((await save({ accessKeyId: "AKIA2" })).keysUnreadable, true);
  assert.equal((await save(keys)).s3Configured, true);
  assert.equal((await connectionsOf("s3"))[0].status, "on");
});

test("where the bucket is comes from where the bucket comes from", async () => {
  process.env.S3_REGION = "eu-west-1";
  process.env.S3_ENDPOINT = "https://elsewhere.test";
  const saved = { bucket: "mine", region: "us-west-2", endpoint: "" };
  const status = await ok("PUT", "/blobs/config", saved);
  assert.equal(status.region, "us-west-2");
  assert.equal(status.endpoint, "(AWS default)");
  process.env.S3_BUCKET = "from-the-server";
  assert.equal((await ok("GET", "/blobs/status")).region, "eu-west-1");
});

test("file storage that the server was started with is not changed here", async () => {
  process.env.S3_ACCESS_KEY_ID = "AKIA1";
  process.env.S3_SECRET_ACCESS_KEY = "from-the-server";
  const keys = { accessKeyId: "AKIA2", secretAccessKey: "mine" };
  assert.match(
    await refused(400, "PUT", "/blobs/config", { bucket: "b", ...keys }),
    /keys are set where HQ's server is started/,
  );
  await ok("PUT", "/blobs/config", { bucket: "b" });
  assert.equal((await connectionsOf("s3"))[0].fixed, false);

  process.env.S3_BUCKET = "from-the-server";
  const [connection] = await connectionsOf("s3");
  assert.equal(connection.name, "from-the-server");
  assert.equal(connection.fixed, true);
  assert.equal((await ok("GET", "/blobs/status")).fixed, true);
  assert.match(
    await refused(400, "PUT", "/blobs/config", { bucket: "mine" }),
    /set where HQ's server is started/,
  );
});

test("the list of mods says which keys the live one still misses", async () => {
  const { mods } = hq.server;
  const { modId } = await mods.saveDraft("ana", {
    manifest: {
      name: "Tool",
      permissions: [],
      pages: [{ id: "p", title: "P", component: "P" }],
      code: `mod.component("P", () => () => h("p", {}, "Hi"));`,
      serverCode: `server.fn("f", () => 1);`,
      server: {
        hosts: ["api.example.com"],
        keys: [
          { name: "api", label: "Example key", host: "api.example.com" },
          { name: "sign", label: "Signing key" },
        ],
      },
    },
  });
  const missing = async (as) =>
    (await ok("GET", "/mods", undefined, as)).mods.find((m) => m.id === modId)
      .missingKeys;
  // Nothing runs for the others yet.
  assert.deepEqual(await missing(), []);
  await mods.enterKey("ana", modId, {
    name: "sign",
    value: "topsecret",
    isDraft: true,
  });
  await mods.review("ana", modId);
  await mods.publish("ana", modId);
  assert.deepEqual(await missing("ben"), ["api"]);
  await mods.enterKey("ana", modId, { name: "api", value: "topsecret" });
  assert.deepEqual(await missing("ben"), []);
});
