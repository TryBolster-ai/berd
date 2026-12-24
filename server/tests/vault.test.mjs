import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { keyFetch } from "../services/keyFetch.mjs";
import { createRedactor } from "../services/redact.mjs";
import { VAULT_OWNERS, VaultService } from "../services/vaultService.mjs";
import { startServer } from "./helpers.mjs";

let hq;
let vault;
const HELD = Object.values(VAULT_OWNERS).map((owner) =>
  owner.endsWith("/") ? `vault://${owner}one` : `vault://${owner}`,
);
before(async () => {
  hq = await startServer();
  await hq.db.exec("DELETE FROM vault_secrets");
  await hq.db.exec("DELETE FROM vault_audit_log");
  vault = new VaultService(
    hq.db,
    fs.mkdtempSync(path.join(os.tmpdir(), "hq-vault-")),
  );
  for (const [i, owner] of Object.values(VAULT_OWNERS).entries())
    await vault.ownedBy(owner).setSecret({
      handle: HELD[i],
      secretValue: "held-secret",
      allowedDomains: ["example.com"],
    });
});
after(() => hq.close());

/* As an admin, because nobody else may change keys. These are out of an admin's reach
   as well, other than in their own place. */
const post = (route, body) => hq.call("POST", route, { as: "ana", body });

test("a secret of one part of HQ is out of reach of everything else", async () => {
  const { secrets } = (await hq.call("GET", "/vault/secrets", { as: "ana" }))
    .body;
  assert.deepEqual(secrets, []);
  const { entries } = (await hq.call("GET", "/vault/audit", { as: "ana" }))
    .body;
  assert.deepEqual(entries, []);
  // The same secret, however its handle is written.
  for (const handle of HELD)
    for (const as of [handle, ` ${handle}`, handle.replace("vault://", "")]) {
      const url = "https://example.com/";
      for (const { status } of [
        await post("/vault/secrets", { handle: as, secretValue: "mine" }),
        await post("/vault/proxy", { handle: as, url }),
        await post("/git/sync", { remoteUrl: url, vaultHandle: as }),
        await hq.call(
          "DELETE",
          `/vault/secrets?handle=${encodeURIComponent(as)}`,
          { as: "ana" },
        ),
      ])
        assert.equal(status, 403, as);
      await assert.rejects(vault.getDecryptedSecretInternal(as), /own place/);
    }
  const mods = vault.ownedBy(VAULT_OWNERS.mods);
  assert.equal((await mods.listSecrets()).length, 1);
  await assert.rejects(
    mods.getDecryptedSecretInternal("vault://workflows/one"),
    /own place/,
  );
});

test("a secret goes only to the hosts it is for", async () => {
  await post("/vault/secrets", {
    handle: "vault://git",
    secretValue: "git-secret-1",
    allowedDomains: ["github.com"],
  });
  const refused = (body) =>
    post("/git/sync", body).then(({ status }) =>
      assert.ok(status >= 400, JSON.stringify(body)),
    );
  for (const remoteUrl of [
    "https://evil.test/x",
    "https://github.com.evil.test/x",
    "http://github.com/x",
    "https://me:pw@github.com/x",
    "ext::sh -c id",
    "file:///etc",
    "--upload-pack=id",
  ])
    await refused({ remoteUrl, vaultHandle: "vault://git" });
  for (const url of ["http://127.0.0.1:1/", "http://localhost/"])
    assert.ok(
      (await post("/vault/proxy", { handle: "vault://git", url })).status >=
        400,
    );
});

test("git gets a secret for one host, and not as an argument", async () => {
  // Stands in for Git: writes down what it was given, and makes the folder.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-git-"));
  const seen = path.join(dir, "seen");
  fs.writeFileSync(
    path.join(dir, "git"),
    `#!/bin/sh
{ echo "ARGS $*"; env | grep ^GIT_CONFIG; } >> "${seen}"
if [ "$1" = clone ]; then for last; do :; done; mkdir -p "$last"; fi
`,
    { mode: 0o755 },
  );
  const before = process.env.PATH;
  process.env.PATH = `${dir}:${before}`;
  try {
    const { status } = await post("/git/sync", {
      repoId: `r${process.pid}`,
      remoteUrl: "https://github.com/a/b",
      vaultHandle: "vault://git",
    });
    assert.equal(status, 200);
  } finally {
    process.env.PATH = before;
  }
  const text = fs.readFileSync(seen, "utf8");
  const header = Buffer.from("x-access-token:git-secret-1").toString("base64");
  assert.match(text, /ARGS clone --depth 20 -- https:\/\/github.com\/a\/b /);
  assert.ok(
    !text
      .match(/^ARGS.*$/gm)
      .join()
      .includes(header),
  );
  assert.match(text, /=http\.https:\/\/github\.com\/\.extraHeader$/m);
  assert.ok(text.includes(`=Authorization: Basic ${header}`));
  assert.match(text, /=http\.followRedirects$/m);
  assert.match(text, /=false$/m);
});

test("the proxy never says a secret, nor takes it along to another host", async () => {
  const save = (handle, secretValue, over = {}) =>
    vault.setSecret({
      handle,
      secretValue,
      allowedDomains: ["api.test"],
      ...over,
    });
  await save("vault://pem", "-----BEGIN\nPEMSECRET-----");
  await save("vault://in-url", "URLSECRET", { injectMode: "query" });
  await save("vault://header", "HEADERSECRET", {
    injectMode: "header",
    headerName: "x-api-key",
  });
  const ask = (handle, url) =>
    vault.proxyRequest({ handle, url }).then(
      (answer) => JSON.stringify(answer),
      (err) => err.message,
    );
  for (const [handle, url] of [
    ["vault://pem", "https://api.test/"],
    ["vault://in-url", "https://a:b@api.test/v1"],
  ])
    assert.doesNotMatch(await ask(handle, url), /SECRET/);

  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, { redirect }) => {
    asked.push([String(url), redirect]);
    return new Response("", {
      status: 302,
      headers: { location: "https://evil.test/?k=HEADERSECRET" },
    });
  };
  try {
    const answer = await ask("vault://header", "https://api.test/");
    assert.match(answer, /"status":302/);
    assert.match(answer, /evil.test/);
    assert.doesNotMatch(answer, /HEADERSECRET/);
    assert.deepEqual(asked, [["https://api.test/", "manual"]]);

    // Anyone can run a server under amazonaws.com.
    await save("vault://s3", "S3SECRET", {
      allowedDomains: ["amazonaws.com"],
    });
    for (const host of [
      "x1.execute-api.us-east-1.amazonaws.com",
      "s3-1.us-east-1.elb.amazonaws.com",
      "ec2-1-2-3-4.compute-1.amazonaws.com",
    ])
      assert.match(await ask("vault://s3", `https://${host}/`), /allowlisted/);
    for (const host of [
      "s3.amazonaws.com",
      "s3.eu-west-1.amazonaws.com",
      "files.s3.dualstack.us-gov-west-1.amazonaws.com",
    ])
      assert.match(await ask("vault://s3", `https://${host}/`), /302/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a request with a key goes along on the same host only", async () => {
  await vault.setSecret({
    handle: "vault://moving",
    secretValue: "MOVINGKEY",
    allowedDomains: ["api.test"],
    injectMode: "query",
    headerName: "key",
  });
  const realFetch = globalThis.fetch;
  let moves = {};
  let asked = [];
  globalThis.fetch = async (url, { method, body }) => {
    asked.push([method, String(url), body]);
    const [status, location] = moves[new URL(url).pathname] ?? [200];
    return new Response(status === 200 ? "{}" : null, {
      status,
      headers: location ? { location } : {},
    });
  };
  const post = async (path, next) => {
    moves = next;
    asked = [];
    const { status, location } = await vault.proxyRequest({
      handle: "vault://moving",
      method: "POST",
      url: `https://api.test${path}`,
      body: { a: 1 },
    });
    return { status, location, asked };
  };
  try {
    const url = (path) => `https://api.test${path}?key=MOVINGKEY`;
    const body = '{"a":1}';
    assert.deepEqual(await post("/a", { "/a": [308, "/a/"] }), {
      status: 200,
      location: undefined,
      asked: [
        ["POST", url("/a"), body],
        ["POST", url("/a/"), body],
      ],
    });
    assert.deepEqual((await post("/a", { "/a": [302, "/b"] })).asked[1], [
      "GET",
      url("/b"),
      undefined,
    ]);
    for (const away of ["http://api.test/a", "//other.test/", "//u:p@api.test"])
      assert.equal((await post("/a", { "/a": [307, away] })).status, 307, away);
    // It gives up on one that never arrives.
    const round = await post("/a", { "/a": [307, "/a"] });
    assert.equal(round.status, 307);
    assert.equal(round.asked.length, 4);
  } finally {
    globalThis.fetch = realFetch;
  }
  await assert.rejects(
    keyFetch("Shop", "https://api.test/", { headers: { "x-key": "a\nKEY" } }),
    (err) =>
      /^Shop could not/.test(err.message) && !err.message.includes("KEY"),
  );
});

test("a secret that is only tried goes by the same rules, and is not kept", async () => {
  const entry = {
    handle: "vault://tried",
    secret: "TRIEDSECRET",
    injectMode: "bearer",
    allowedDomains: ["api.test"],
  };
  const before = await vault.listSecrets();
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, { headers }) => {
    asked.push([String(url), headers.Authorization]);
    return Response.json({ you: "sent TRIEDSECRET" }, { status: 401 });
  };
  try {
    for (const url of ["https://evil.test/", "http://api.test/"])
      await assert.rejects(vault.requestWith(entry, { url }), /allow|HTTPS/);
    const answer = await vault.requestWith(entry, { url: "https://api.test/" });
    assert.equal(answer.status, 401);
    assert.doesNotMatch(JSON.stringify(answer), /TRIEDSECRET/);
    assert.deepEqual(asked, [["https://api.test/", "Bearer TRIEDSECRET"]]);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(await vault.listSecrets(), before);
});

test("another key under the name of an AI account does not disconnect it", async () => {
  const save = (body) =>
    post("/vault/secrets", { handle: "vault://anthropic-prod", ...body });
  await save({ provider: "anthropic", secretValue: "first" });
  // What the form in Settings sends for every key.
  for (const body of [
    { provider: "custom", secretValue: "second" },
    { secretValue: "second", handle: " anthropic-prod" },
  ]) {
    const { status, body: answer } = await save(body);
    assert.equal(status, 409);
    assert.match(answer.error, /^Anthropic is connected in Apps now/);
  }
  assert.equal(await vault.providerOf("anthropic-prod"), "anthropic");
  // The app from before Apps says which provider it is for.
  const again = await save({ provider: "anthropic", secretValue: "third" });
  assert.equal(again.status, 200);
  await vault.deleteSecret("vault://anthropic-prod");
  assert.equal(await vault.providerOf("anthropic-prod"), null);
});

test("a name that only looks like another part's is logged like any other", async () => {
  const handle = "vault://google_oauth_client_secret_ads";
  await vault.setSecret({ handle, secretValue: "ads-secret" });
  assert.ok((await vault.getAuditLog()).some((e) => e.handle === handle));
});

test("a secret is taken out of an answer however it is written", () => {
  const secret = `to"p/sec+ret? ~!(1)'`;
  const { text, json } = createRedactor(secret);
  const base64 = (t) => Buffer.from(t).toString("base64");
  for (const shown of [
    secret,
    encodeURIComponent(secret),
    new URL(`https://x.test/?a=${encodeURIComponent(secret)}`).search.slice(3),
    new URLSearchParams({ a: secret }).toString().slice(2),
    JSON.stringify(secret).slice(1, -1),
    JSON.stringify(secret).slice(1, -1).replaceAll("/", "\\/"),
    base64(secret),
    base64(`me:${secret}`),
    base64(`user:${secret}`),
    Buffer.from(secret).toString("base64url"),
  ]) {
    assert.ok(!text(`a ${shown} b`).includes(shown), shown);
    const inside = JSON.stringify(json({ [shown]: [{ a: `x${shown}` }] }));
    assert.ok(!inside.includes(JSON.stringify(shown).slice(1, -1)), shown);
  }
  assert.deepEqual(json({ n: 1, no: null, yes: "fine" }), {
    n: 1,
    no: null,
    yes: "fine",
  });
  for (const digits of ["123456789", "48151623421084815162"])
    assert.doesNotMatch(
      JSON.stringify(createRedactor(digits).json(JSON.parse(`[${digits}]`))),
      /\d/,
    );
  assert.deepEqual(createRedactor("123456789").json([12, 0.5]), [12, 0.5]);
  // Too short to tell from ordinary text.
  assert.equal(createRedactor("ab").text("cab"), "cab");
});
