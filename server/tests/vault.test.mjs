import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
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

const post = (route, body) => hq.call("POST", route, { as: "ben", body });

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
          { as: "ben" },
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
});

test("a secret is taken out of an answer however it is written", () => {
  const secret = 'to"p/sec+ret?';
  const { text, json } = createRedactor(secret);
  const base64 = (t) => Buffer.from(t).toString("base64");
  for (const shown of [
    secret,
    encodeURIComponent(secret),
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
  // Too short to tell from ordinary text.
  assert.equal(createRedactor("ab").text("cab"), "cab");
});
