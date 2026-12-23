import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, test } from "node:test";
import { checkRequest, isPublicAddress } from "../mods/backend/egress.mjs";
import { runInSandbox } from "../mods/backend/sandbox.mjs";
import { checkManifest } from "../mods/manifest.mjs";
import { startServer } from "./helpers.mjs";

/** Stands in for the model: whatever is asked, this is the answer. */
let reviewed = '{"findings":[]}';
const realFetch = globalThis.fetch;
let hq;
before(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("http://127.0.0.1")) return realFetch(url, init);
    const events = [
      { type: "message_start", message: { usage: { input_tokens: 1 } } },
      {
        type: "content_block_delta",
        delta: { type: "text_delta", text: reviewed },
      },
      { type: "message_delta", delta: {}, usage: { output_tokens: 1 } },
    ];
    return new Response(
      events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    );
  };
  hq = await startServer();
  await hq.db.exec("DELETE FROM hq_mods");
  await hq.db.exec("DELETE FROM hq_mod_runs");
  await hq.db.exec("UPDATE users SET permissions_json = NULL WHERE id = 'ben'");
});
after(async () => {
  await hq.close();
  globalThis.fetch = realFetch;
  delete process.env.ANTHROPIC_API_KEY;
});

const CODE = `mod.component("P", () => () => h("p", {}, "Hi"));`;
const make = (serverCode, server = {}, permissions = []) => ({
  name: "Tool",
  permissions,
  pages: [{ id: "p", title: "P", component: "P" }],
  code: CODE,
  serverCode,
  server,
});
const draft = async (as, manifest, modId) =>
  (await hq.server.mods.saveDraft(as, { modId, manifest })).modId;
const post = (as, path, body = {}) =>
  hq.call("POST", `/mods/${path}`, { as, body });
const publish = async (as, id, body) => {
  await post(as, `${id}/review`);
  return post(as, `${id}/publish`, body);
};
const answer = async (as, id, fn, input, isDraft = false) => {
  const res = await post(as, `${id}/call${isDraft ? "?draft=1" : ""}`, {
    fn,
    input,
  });
  return res.status === 200 ? res.body.value : res;
};
const backendOf = async (id, isDraft) =>
  (
    await hq.call("GET", `/mods/${id}/backend${isDraft ? "?draft=1" : ""}`, {
      as: "ana",
    })
  ).body;

test("server code has nothing but what HQ gives it", async () => {
  const run = (code, host = async () => null) =>
    runInSandbox({
      code: `server.fn("f", async (input) => { ${code} });`,
      fn: "f",
      input: 2,
      context: {},
      host,
    }).then(
      ({ value }) => value,
      (err) => `failed: ${err.message}`,
    );
  const [names, sum, forever, waits, asked, refused, memory] =
    await Promise.all([
      run(
        `return ["process", "require", "fetch", "Worker", "WebAssembly", "__send", "setTimeout"].filter((n) => n in globalThis);`,
      ),
      run("return input + 1;"),
      run("for (;;);"),
      run("console.log('x'); await null; for (;;);"),
      run("return await hq.hmac('k', 'x');", async (op, args) => [op, args]),
      run("return await hq.ai('x');", async () => {
        throw new Error("postgres://secret@db");
      }),
      run("const a = []; for (;;) a.push('x'.repeat(1e6) + a.length);"),
    ]);
  assert.deepEqual(names, []);
  assert.equal(sum, 3);
  assert.match(forever, /worked for too long/);
  assert.match(waits, /worked for too long/);
  assert.deepEqual(asked, ["hmac", ["k", "x"]]);
  assert.equal(refused, "failed: HQ could not do that");
  assert.match(memory, /^failed: /);
});

test("requests go only to named hosts on the public internet", () => {
  const ok = (url) => checkRequest({ url }, ["api.example.com"]);
  assert.equal(ok("https://api.example.com/x").method, "GET");
  for (const url of [
    "http://api.example.com/",
    "https://evil.test/",
    "https://api.example.com.evil.test/",
    "https://api.example.com@evil.test/",
    "https://x:y@api.example.com/",
    "https://api.example.com:5432/",
    "file:///etc/passwd",
  ])
    assert.throws(() => ok(url), url);
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "169.254.169.254",
    "172.20.0.1",
    "192.168.1.1",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::ffff:169.254.169.254",
    "fd00:ec2::254",
    "fe80::1",
    "64:ff9b::a9fe:a9fe",
    "2002:a9fe:a9fe::1",
  ])
    assert.equal(isPublicAddress(address), false, address);
  for (const address of ["93.184.216.34", "2606:4700::1111"])
    assert.equal(isPublicAddress(address), true, address);
});

test("a manifest names everything its server code does", () => {
  const f = (body) => `server.fn("f", async () => { ${body} });`;
  const fine = checkManifest(
    make(f("return 1;"), {
      hosts: ["a.test"],
      keys: [{ name: "k", host: "a.test", header: "X-Api-Key" }],
      schedules: [{ name: "a", cron: "0,15,30 9 * * mon-fri", fn: "f" }],
    }),
  );
  assert.equal(fine.server.keys[0].header, "X-Api-Key");
  for (const bad of [
    make(f("return hq.fetch({ url: 'https://a.test' });")),
    make(f("return hq.post({});")),
    make(f("return hq.read('tasks');")),
    make(f("return hq.read('me');"), {}, ["read:me"]),
    make(f("hq.do('addTask', {});"), {}, ["do:addTask"]),
    make(f("return 1;"), {
      schedules: [{ name: "a", cron: "*/5 * * * *", fn: "f" }],
    }),
    make(f("return 1;"), {
      schedules: [{ name: "a", cron: "0,50 * * * *", fn: "nope" }],
    }),
    make(f("return 1;"), { webhook: "nope" }),
    make(f("return 1;"), { hosts: ["localhost"] }),
    make(f("return 1;"), { hosts: ["10.0.0.1"] }),
    make(f("return 1;"), { keys: [{ name: "k", host: "other.test" }] }),
    make(f("return 1;"), {
      hosts: ["a.test"],
      keys: [{ name: "k", host: "a.test", header: "Referer" }],
    }),
    ...["0 9 30 2 *", "0 25 * * *", "0 9 * * someday", "0 9 * *"].map((cron) =>
      make(f("return 1;"), { schedules: [{ name: "a", cron, fn: "f" }] }),
    ),
    make("", { webhook: "f" }),
    { ...make(f("return 1;")), code: `${CODE} hq.server("missing");` },
  ])
    assert.throws(() => checkManifest(bad), JSON.stringify(bad));
});

test("a draft runs for its author alone, on data of its own", async () => {
  const code = `server.fn("count", async () => {
    const n = ((await hq.storage.get("n")) ?? 0) + 1;
    await hq.storage.set("n", n);
    return n;
  });
  server.fn("who", (input, context) => [input.a, context.user.id]);`;
  const id = await draft("ana", make(code, {}, ["storage"]));
  assert.equal(await answer("ana", id, "count", {}, true), 1);
  assert.equal(await answer("ana", id, "count", {}, true), 2);
  assert.equal((await answer("ben", id, "count", {}, true)).status, 404);
  assert.equal((await answer("ana", id, "count", {})).status, 404);

  assert.equal((await publish("ana", id)).status, 200);
  assert.equal(await answer("ben", id, "count", {}), 1);
  assert.deepEqual(await answer("ben", id, "who", { a: 5 }), [5, "ben"]);
  assert.equal((await answer("ben", id, "__proto__", {})).status, 404);
  const rows = await hq.db.queryAll(
    "SELECT mod_id FROM hq_mod_storage WHERE mod_id LIKE ?",
    [`${id}%`],
  );
  assert.deepEqual(
    rows.map((r) => r.mod_id),
    [id],
  );
  await post("ana", `${id}/enabled`, { enabled: false });
  assert.equal((await answer("ben", id, "count", {})).status, 404);
});

test("nothing a mod answers or stores ends HQ, however deep it is", async () => {
  const deep = "[".repeat(6000) + "]".repeat(6000);
  const id = await draft(
    "ana",
    make(
      `server.fn("f", () => { let a = null; for (let i = 0; i < 6000; i++) a = { a }; return a; });
       server.fn("ok", () => "still here");`,
      {},
      ["storage"],
    ),
  );
  await answer("ana", id, "f", {}, true);
  await hq.db.exec(
    "INSERT INTO hq_mod_storage (mod_id, key, value_json, updated_at) VALUES (?, 'deep', ?, '')",
    [`${id}~ana`, deep],
  );
  for (const [path, shown] of [
    ["storage?draft=1", `{"values":{"deep":${deep}}}`],
    ["storage?draft=1&key=deep", `{"value":${deep}}`],
    ["storage?draft=1&key=gone", '{"value":null}'],
  ]) {
    const res = await realFetch(`${hq.base}/mods/${id}/${path}`, {
      headers: { authorization: `Bearer ${hq.tokens.ana}` },
    });
    assert.equal(await res.text(), shown);
  }
  assert.equal(await answer("ana", id, "ok", {}, true), "still here");
});

test("server code sees open channels only, even for a private channel's owner", async () => {
  for (const [channel, text] of [
    ["bugs", "open words"],
    ["secret", "private words"],
  ])
    await hq.db.insertMessage(channel, {
      id: `mb-${channel}-${process.pid}`,
      author: "ana",
      time: "",
      text,
      reactions: [],
      replies: [],
    });
  const id = await draft(
    "ana",
    make(
      `server.fn("see", async () => ({
        channels: (await hq.read("channels")).map((c) => c.id),
        open: await hq.read("messages", { channelId: "bugs" }),
        secret: await hq.read("messages", { channelId: "secret" }),
      }));
      server.fn("say", ({ channelId }) => hq.post({ channelId, text: "From the mod" }));`,
      {},
      ["read:channels", "read:messages", "server:post"],
    ),
  );
  const seen = await answer("ana", id, "see", {}, true);
  assert.ok(seen.channels.includes("bugs"));
  assert.ok(!seen.channels.includes("secret"));
  assert.ok(seen.open.some((m) => m.text === "open words"));
  assert.deepEqual(seen.secret, []);
  const say = (channelId) => answer("ana", id, "say", { channelId }, true);
  assert.equal((await say("secret")).status, 400);
  assert.equal((await say("dm:person:ana:ben")).status, 400);
  const { messageId } = await say("bugs");
  const sent = await hq.db.getMessage(messageId);
  assert.equal(sent.author, "Tool");
  assert.equal(sent.badge, "Mod");
});

test("a key is entered, used and never shown", async () => {
  const server = {
    hosts: ["api.example.com", "other.example.com"],
    keys: [
      { name: "api", label: "Example key", host: "api.example.com" },
      { name: "sign", label: "Signing key" },
    ],
  };
  const code = `server.fn("sign", (text) => hq.hmac("sign", text));
    server.fn("leak", (url) => hq.fetch({ url, key: "api" }));`;
  const id = await draft("ana", make(code, server));
  assert.match(
    (await answer("ana", id, "sign", "x", true)).body.error,
    /Enter the key/,
  );
  const enter = (as, name, value, isDraft = true) =>
    post(as, `${id}/key${isDraft ? "?draft=1" : ""}`, { name, value });
  assert.equal((await enter("ana", "sign", "topsecret")).status, 200);
  assert.equal((await enter("ana", "api", "topsecret")).status, 200);
  assert.equal(
    await answer("ana", id, "sign", "x", true),
    crypto.createHmac("sha256", "topsecret").update("x").digest("hex"),
  );
  const wrong = await answer(
    "ana",
    id,
    "leak",
    "https://other.example.com/",
    true,
  );
  assert.match(wrong.body.error, /not for other/);

  const shown = await backendOf(id, true);
  assert.deepEqual(
    shown.keys.map((k) => k.entered),
    [true, true],
  );
  assert.ok(!JSON.stringify(shown).includes("topsecret"));
  const { secrets } = (await hq.call("GET", "/vault/secrets", { as: "ana" }))
    .body;
  assert.ok(!secrets.some((s) => s.handle.includes("mods/")));
  const [{ handle }] = await hq.db.queryAll(
    "SELECT handle FROM vault_secrets WHERE provider = 'mod'",
  );
  const viaVault = await hq.call("POST", "/vault/proxy", {
    as: "ben",
    body: { handle, url: "https://api.example.com/" },
  });
  assert.equal(viaVault.status, 403);

  // What was entered while trying it goes along, and needs no second entry.
  await publish("ana", id);
  assert.match(await answer("ben", id, "sign", "x"), /^[0-9a-f]{64}$/);
  assert.equal((await enter("ben", "sign", "mine", false)).status, 403);
  // A version that sends it elsewhere has to ask again.
  await draft(
    "ana",
    make(code, {
      ...server,
      keys: [{ ...server.keys[0], host: "other.example.com" }, server.keys[1]],
    }),
    id,
  );
  await publish("ana", id);
  assert.deepEqual(
    (await backendOf(id)).keys.map((k) => k.entered),
    [false, true],
  );
  // Going back finds the key of that version again.
  await post("ana", `${id}/undo`);
  assert.deepEqual(
    (await backendOf(id)).keys.map((k) => k.entered),
    [true, true],
  );
  await hq.call("DELETE", `/mods/${id}`, { as: "ana" });
  assert.deepEqual(
    await hq.db.queryAll(
      "SELECT handle FROM vault_secrets WHERE provider = 'mod'",
    ),
    [],
  );
});

test("schedules run once however many servers look, and stop after failing", async () => {
  const id = await draft(
    "ana",
    make(
      `server.fn("tick", async () => { await hq.storage.set("ran", ((await hq.storage.get("ran")) ?? 0) + 1); });
       server.fn("bad", () => { console.log("trying"); throw new Error("no luck"); });`,
      {
        schedules: [
          { name: "Daily", cron: "0 9 * * *", fn: "tick" },
          { name: "Broken", cron: "30 9 * * *", fn: "bad" },
        ],
      },
      ["storage"],
    ),
  );
  const { mods } = hq.server;
  const at = (day, time) =>
    mods.tick(new Date(`2026-03-${10 + day}T${time}:10Z`));
  await at(0, "09:00");
  await mods.idle();
  assert.deepEqual((await backendOf(id)).runs, []);

  await publish("ana", id);
  await Promise.all([at(1, "09:00"), at(1, "09:00"), at(1, "09:01")]);
  await mods.idle();
  const values = (await hq.call("GET", `/mods/${id}/storage`, { as: "ben" }))
    .body.values;
  assert.deepEqual(values, { ran: 1 });

  for (let day = 1; day <= 7; day += 1) {
    await at(day, "09:30");
    await mods.idle();
  }
  const state = await backendOf(id);
  assert.match(state.paused, /no luck/);
  assert.equal(state.runs.filter((r) => r.fn === "bad").length, 5);
  assert.equal(state.runs[0].log, "trying\n");
  await post("ana", `${id}/enabled`, { enabled: true });
  assert.equal((await backendOf(id)).paused, null);
  // One more failure is the first again, not the sixth.
  await at(8, "09:30");
  await mods.idle();
  assert.equal((await backendOf(id)).paused, null);
});

test("going back to a version that works starts a mod that stopped", async () => {
  const hook = (body) =>
    make(`server.fn("got", () => { ${body} });`, { webhook: "got" });
  const id = await draft("ana", hook("return 1;"));
  await publish("ana", id);
  const { hookUrl } = await backendOf(id);
  await draft("ana", hook('throw new Error("broken");'), id);
  await publish("ana", id);
  const send = async () =>
    (await realFetch(hookUrl, { method: "POST", body: "{}" })).status;
  for (let i = 0; i < 5; i += 1) assert.equal(await send(), 202);
  await hq.server.mods.idle();
  assert.match((await backendOf(id)).paused, /broken/);
  assert.equal(await send(), 503);

  await post("ana", `${id}/undo`);
  const back = await backendOf(id);
  assert.equal(back.paused, null);
  assert.equal(back.hookUrl, hookUrl);
  assert.equal(await send(), 202);
  await hq.server.mods.idle();
  assert.equal((await backendOf(id)).runs[0].error, null);
});

test("a burst of deliveries loses nothing and pauses nothing", async () => {
  // Reads, waits and writes: two at once would lose one of them.
  const id = await draft(
    "ana",
    make(
      `server.fn("got", async () => {
        const n = (await hq.storage.get("n")) ?? 0;
        await hq.read("people");
        await hq.storage.set("n", n + 1);
      });`,
      { webhook: "got" },
      ["storage", "read:people"],
    ),
  );
  await publish("ana", id);
  const { hookUrl } = await backendOf(id);
  const sent = await Promise.all(
    Array.from({ length: 30 }, () =>
      realFetch(hookUrl, { method: "POST", body: "{}" }),
    ),
  );
  assert.ok(sent.every((r) => r.status === 202));
  await hq.server.mods.idle();
  const { values } = (
    await hq.call("GET", `/mods/${id}/storage`, { as: "ana" })
  ).body;
  assert.equal(values.n, 30);
  assert.equal((await backendOf(id)).paused, null);
});

test("what a mod stores has a limit, and counting loses nothing", async () => {
  const id = await draft(
    "ana",
    make(
      `server.fn("fill", async () => {
        for (let i = 0; i < 60; i += 1)
          await hq.storage.set("k" + i, "x".repeat(99000));
      });
      server.fn("count", () => hq.storage.add("n"));`,
      {},
      ["storage"],
    ),
  );
  const storage = (body) => post("ana", `${id}/storage?draft=1`, body);
  await Promise.all(
    Array.from({ length: 10 }, () => storage({ key: "n", add: 2 })),
  );
  assert.equal(await answer("ana", id, "count", {}, true), 21);
  const one = await hq.call("GET", `/mods/${id}/storage?draft=1&key=n`, {
    as: "ana",
  });
  assert.equal(one.body.value, 21);
  await storage({ key: "word", value: "a" });
  assert.equal((await storage({ key: "word", add: 1 })).status, 400);
  assert.equal((await storage({ key: "n", add: "1" })).status, 400);
  const full = await answer("ana", id, "fill", {}, true);
  assert.match(full.body.error, /as much as it can/);
  await post("ana", `${id}/discard`);
});

test("other tools reach a mod at its own address", async () => {
  const id = await draft(
    "ana",
    make(
      `server.fn("got", (d) => hq.storage.set("last", [d.body, d.query.a, Object.keys(d.headers)]));`,
      { webhook: "got" },
      ["storage"],
    ),
  );
  assert.equal((await backendOf(id, true)).hookUrl, null);
  await publish("ana", id);
  const { hookUrl } = await backendOf(id);
  const send = (url) =>
    realFetch(url, {
      method: "POST",
      headers: { "x-hub-signature-256": "s", cookie: "c" },
      body: '{"n":1}',
    });
  assert.equal((await send(`${hookUrl}?a=b`)).status, 202);
  assert.equal(
    (await send(hookUrl.replace(/.{40}$/, "0".repeat(40)))).status,
    404,
  );
  await hq.server.mods.idle();
  const values = (await hq.call("GET", `/mods/${id}/storage`, { as: "ana" }))
    .body.values;
  assert.deepEqual(values.last.slice(0, 2), [{ n: 1 }, "b"]);
  assert.ok(values.last[2].includes("x-hub-signature-256"));
  assert.ok(!values.last[2].includes("cookie"));
  const other = await hq.call("GET", `/mods/${id}/backend`, { as: "ben" });
  assert.equal(other.status, 403);
  await post("ana", `${id}/enabled`, { enabled: false });
  assert.equal((await send(hookUrl)).status, 404);
});

test("what the check finds is shown before a mod reaches everyone", async () => {
  const id = await draft("ana", make(`server.fn("f", () => 1);`));
  assert.equal((await post("ana", `${id}/publish`)).status, 409);
  reviewed =
    'Here: {"findings":[{"level":"stop","text":"It copies messages out."}]}';
  const { body } = await post("ana", `${id}/review`);
  assert.deepEqual(body.findings, [
    { level: "stop", text: "It copies messages out." },
  ]);
  assert.equal((await post("ana", `${id}/publish`)).status, 409);
  // Another version has not been checked, whatever was found before.
  await draft("ana", make(`server.fn("f", () => 2);`), id);
  assert.equal(
    (await post("ana", `${id}/publish`, { acceptFindings: true })).status,
    409,
  );
  reviewed = "not json";
  const again = await post("ana", `${id}/review`);
  assert.match(again.body.findings[0].text, /could not run/);
  // A check that did not run is tried again, and holds nobody up.
  reviewed = '{"findings":[]}';
  assert.deepEqual((await post("ana", `${id}/review`)).body.findings, []);
  assert.equal((await post("ana", `${id}/publish`)).status, 200);
});

test("a mod that only draws is checked as well", async () => {
  const { name, permissions, pages, code } = make("");
  const id = await draft("ana", { name, permissions, pages, code });
  assert.equal((await post("ana", `${id}/publish`)).status, 409);
  reviewed = '{"findings":[{"level":"stop","text":"It fakes a sign-in."}]}';
  const { body } = await post("ana", `${id}/review`);
  assert.equal(body.findings[0].level, "stop");
  assert.equal((await post("ana", `${id}/publish`)).status, 409);
  reviewed = '{"findings":[]}';
});

test("a mod saved before positions existed still has its places", async () => {
  const id = await draft("ana", {
    name: "Old",
    permissions: [],
    inject: [
      { anchor: "page.top", component: "P" },
      { anchor: "channel.composer", component: "P" },
    ],
    code: CODE,
  });
  await publish("ana", id);
  const row = await hq.db.queryOne(
    "SELECT id, manifest_json FROM hq_mod_versions WHERE mod_id = ?",
    [id],
  );
  const old = JSON.parse(row.manifest_json);
  for (const i of old.inject) delete i.position;
  await hq.db.exec(
    "UPDATE hq_mod_versions SET manifest_json = ? WHERE id = ?",
    [JSON.stringify(old), row.id],
  );
  const { mods } = (await hq.call("GET", "/mods", { as: "ben" })).body;
  assert.deepEqual(
    mods.find((m) => m.id === id).live.manifest.inject.map((i) => i.position),
    ["append", "before"],
  );
});

test("mods that take over the same spot are named", async () => {
  const over = (name) => ({
    name,
    permissions: [],
    inject: [
      { anchor: "sidebar.files", position: "replace", component: "P" },
      { anchor: "page.top", component: "P" },
    ],
    code: CODE,
  });
  const first = await draft("ana", over("First"));
  await publish("ana", first);
  const second = await draft("ana", over("Second"));
  const { clashes, takes } = (await post("ana", `${second}/review`)).body;
  assert.deepEqual(clashes, [{ spot: "sidebar.files", mod: "First" }]);
  assert.deepEqual(takes, ["sidebar.files"]);
});

test("a removed person's draft and keys go, and nobody gets their id", async () => {
  const change = (body) =>
    hq.call("POST", "/workspace/changes", {
      as: "ana",
      body: { change: { id: `mb-${process.pid}-${Math.random()}`, ...body } },
    });
  const add = (handle, email) =>
    change({
      collection: "people",
      key: "zed",
      op: "create",
      value: { name: "Zed", handle, email },
    });
  assert.equal((await add("@zed", "zed@x.test")).status, 200);
  const server = {
    keys: [{ name: "sign", label: "Signing key" }],
  };
  const code = make("server.fn('f', () => 1);", server);
  const mods = hq.server.mods;
  const { modId: own } = await mods.saveDraft("zed", { manifest: code });
  await mods.enterKey("zed", own, {
    name: "sign",
    value: "zeds-key",
    isDraft: true,
  });
  const keys = async () =>
    (await hq.db.queryAll("SELECT handle FROM vault_secrets")).length;
  const before = await keys();
  assert.equal(
    (await change({ collection: "people", key: "zed", op: "delete" })).status,
    200,
  );
  assert.equal(await keys(), before - 1);
  assert.deepEqual(
    await hq.db.queryAll(
      "SELECT mod_id FROM hq_mod_drafts WHERE owner_id = ?",
      ["zed"],
    ),
    [],
  );
  // What they published would otherwise be the next one's.
  assert.equal((await add("@zed2", "zed2@x.test")).status, 409);
});
