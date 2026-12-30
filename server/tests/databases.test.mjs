import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createDatabases } from "../databases/index.mjs";
import { isDestructiveScript, isWriteScript } from "../databases/drivers.mjs";
import { VAULT_OWNERS, VaultService } from "../services/vaultService.mjs";
import { startServer } from "./helpers.mjs";

/* On a real server with its real vault. This had a vault of its own, which took what the
   real one refuses, so it passed while nobody could add a database with a password. */
let hq;
let tmpDir;
let targetDbPath;
before(async () => {
  hq = await startServer();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-db-test-"));
  targetDbPath = path.join(tmpDir, "sample.db");
  const sample = new DatabaseSync(targetDbPath);
  sample.exec(
    "CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO projects (name) VALUES ('Kitchen'), ('Deck');",
  );
  sample.close();
});
after(async () => {
  await hq.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const call = (method, route, as, body) =>
  hq.call(method, `/databases${route}`, { as, body });

/** Stands in for a Postgres server: writes down each password it gets, and refuses it. */
async function startPostgres(t) {
  const passwords = [];
  const server = net.createServer((socket) => {
    let greeted = false;
    socket.on("error", () => {});
    socket.on("data", (data) => {
      if (!greeted) {
        greeted = true;
        // "Send me the password as it is."
        return socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 3]));
      }
      if (data[0] !== 0x70) return;
      passwords.push(data.toString("utf8", 5, data.length - 1));
      const fields = Buffer.from("SFATAL\0C28P01\0Mwrong password\0\0");
      const head = Buffer.alloc(5);
      head.write("E");
      head.writeInt32BE(fields.length + 4, 1);
      socket.end(Buffer.concat([head, fields]));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { passwords, port: server.address().port };
}

test("enforces private per-person ACLs, read-only guards, destructive confirmations, and live queries", async () => {
  assert.equal(isWriteScript("mysql", "SELECT * FROM users"), false);
  assert.equal(isWriteScript("mysql", "DELETE FROM users WHERE id = 1"), true);
  assert.equal(isDestructiveScript("mysql", "DROP TABLE users"), true);
  assert.equal(isWriteScript("redis", "GET foo"), false);
  assert.equal(isWriteScript("redis", "FLUSHALL"), true);
  assert.equal(isDestructiveScript("redis", "FLUSHALL"), true);

  // 1. Owner creates a private SQLite database connection.
  const created = await call("POST", "", "ana", {
    name: "cost-certified",
    engine: "sqlite",
    config: { filePath: targetDbPath },
    visibility: "private",
  });
  assert.equal(created.status, 201);
  const dbId = created.body.database.id;

  // 2. Uninvited user cannot see or query it.
  const benList = await call("GET", "", "ben");
  assert.equal(benList.body.databases.length, 0);
  const benTables = await call("GET", `/${dbId}/tables`, "ben");
  assert.equal(benTables.status, 404);

  // 3. Owner shares with Ben as viewer (read-only).
  const shared = await call("PATCH", `/${dbId}`, "ana", {
    members: [{ personId: "ben", role: "viewer" }],
  });
  assert.equal(shared.status, 200);

  const tables = await call("GET", `/${dbId}/tables`, "ben");
  assert.equal(tables.status, 200);
  assert.deepEqual(
    tables.body.tables.map((t) => t.name),
    ["projects"],
  );

  const browse = await call("GET", `/${dbId}/tables/projects`, "ben");
  assert.equal(browse.status, 200);
  assert.equal(browse.body.rowCount, 2);

  // Viewer is blocked from writes.
  const blocked = await call("POST", `/${dbId}/query`, "ben", {
    script: "INSERT INTO projects (name) VALUES ('Fence')",
  });
  assert.equal(blocked.status, 403);

  // 4. Owner runs destructive query -> requires confirmation first.
  const needsConfirm = await call("POST", `/${dbId}/query`, "ana", {
    script: "DROP TABLE projects",
  });
  assert.equal(needsConfirm.status, 409);
  assert.equal(needsConfirm.body.requiresConfirmation, true);

  const confirmed = await call("POST", `/${dbId}/query`, "ana", {
    script: "DROP TABLE projects",
    confirmed: true,
  });
  assert.equal(confirmed.status, 200);
});

test("a database is added with its password, which only that database gets to see", async (t) => {
  const { passwords, port } = await startPostgres(t);
  const created = await call("POST", "", "ana", {
    name: "with-password",
    engine: "postgres",
    config: { host: "127.0.0.1", port, username: "reader", database: "test" },
    secrets: { password: "first-password", sshPassword: "ssh-password" },
    visibility: "company",
  });
  assert.equal(created.status, 201, created.body.error);
  const { id, hasSecrets } = created.body.database;
  assert.equal(hasSecrets, true);

  const refused = await call("GET", `/${id}/tables`, "ben");
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /wrong password/);

  // A new password leaves what else is kept, and other changes leave the password.
  await call("PATCH", `/${id}`, "ana", { secrets: { password: "second" } });
  await call("PATCH", `/${id}`, "ana", { name: "renamed" });
  await call("POST", `/${id}/test`, "ana", {});
  assert.deepEqual(passwords, ["first-password", "second"]);
  const kept = await hq.db.queryAll(
    "SELECT handle, ciphertext_b64 FROM vault_secrets",
  );
  assert.deepEqual(
    kept.map((s) => s.handle),
    [`vault://databases/${id}`],
  );

  const list = await call("GET", "", "ana");
  const { secrets } = (await hq.call("GET", "/vault/secrets", { as: "ana" }))
    .body;
  assert.deepEqual(secrets, []);
  assert.doesNotMatch(
    JSON.stringify([created.body, refused.body, list.body, kept]),
    /first-password|second|ssh-password/,
  );

  // Without it, HQ says so and does not try the database with no password.
  await hq.db.exec("DELETE FROM vault_secrets");
  const lost = await call("GET", `/${id}/tables`, "ana");
  assert.match(lost.body.error, /no longer has the password/);
  assert.equal(passwords.length, 2);
  await call("PATCH", `/${id}`, "ana", { secrets: { password: "third" } });
  await call("GET", `/${id}/tables`, "ana");
  assert.equal(passwords.at(-1), "third");

  assert.equal((await call("DELETE", `/${id}`, "ana")).status, 200);
  assert.deepEqual(await hq.db.queryAll("SELECT * FROM vault_secrets"), []);
});

test("a database can be put in a folder, and only who may open it is told", async () => {
  const add = async (visibility) =>
    (
      await call("POST", "", "ana", {
        name: visibility,
        engine: "sqlite",
        config: { filePath: targetDbPath },
        visibility,
      })
    ).body.database.id;
  const stuff = (method, route, body, as = "ana") =>
    hq.call(method, `/stuff${route}`, { as, body });
  const told = async (as) =>
    (await stuff("GET", "?in=files", undefined, as)).body.places
      .map((p) => [p.id, p.parentId])
      .filter(([id]) => id.startsWith("database:"))
      .sort();

  const folder = (
    await stuff("POST", "/folders", { title: "Data", position: 1 })
  ).body.place.id;
  const [open, mine] = [await add("company"), await add("private")];
  for (const id of [open, mine]) {
    const moves = [{ id: `database:${id}`, parentId: folder, position: 1 }];
    const { status, body } = await stuff("POST", "/places", { moves });
    assert.equal(status, 200, body.error);
  }
  const both = [open, mine].map((id) => [`database:${id}`, folder]);
  assert.deepEqual(await told("ana"), both.sort());
  assert.deepEqual(await told("ben"), [[`database:${open}`, folder]]);

  // Its place goes with it.
  for (const id of [open, mine])
    assert.equal((await call("DELETE", `/${id}`, "ana")).status, 200);
  assert.deepEqual(
    await hq.db.queryAll(
      "SELECT id FROM stuff_places WHERE id LIKE 'database:%'",
    ),
    [],
  );
});

/** Databases on the same tables as the server, with one part that can be made to fail. */
function apart({ adapter = hq.db, vault = new VaultService(hq.db, tmpDir) }) {
  const parts = createDatabases({
    adapter,
    vault,
    readBody: async (req) => req.body,
  });
  const add = () =>
    parts.handleRoute({
      req: {
        method: "POST",
        body: {
          name: "half",
          engine: "sqlite",
          config: { filePath: targetDbPath },
          secrets: { password: "half-password", sshPassword: "ssh" },
        },
      },
      pathname: "/api/v1/databases",
      url: new URL("http://127.0.0.1/api/v1/databases"),
      auth: { userId: "ben" },
    });
  return { ...parts, add };
}
const halves = async () => ({
  listed: (await call("GET", "", "ben")).body.databases.filter(
    (d) => d.name === "half",
  ).length,
  kept: (
    await new VaultService(hq.db, tmpDir)
      .ownedBy(VAULT_OWNERS.databases)
      .listSecrets()
  ).length,
});

test("a database that cannot be added leaves nothing behind", async () => {
  const vault = new VaultService(hq.db, tmpDir);
  vault.setSecret = async () => {
    throw new Error("the vault is broken");
  };
  await assert.rejects(apart({ vault }).add(), /vault is broken/);
  assert.deepEqual(await halves(), { listed: 0, kept: 0 });

  const adapter = {
    queryAll: (...args) => hq.db.queryAll(...args),
    queryOne: (...args) => hq.db.queryOne(...args),
    async exec(sql, params) {
      if (sql.includes("INTO hq_databases"))
        throw new Error("the disk is full");
      return hq.db.exec(sql, params);
    },
  };
  await assert.rejects(apart({ adapter }).add(), /disk is full/);
  assert.deepEqual(await halves(), { listed: 0, kept: 0 });
});

test("agents use the same password, and never see it", async () => {
  const { add, agentTools } = apart({});
  const { body } = await add();
  assert.deepEqual(await halves(), { listed: 1, kept: 1 });
  const run = (name, args, userId) =>
    agentTools.find((tool) => tool.name === name).run(args, { userId });
  const databaseId = body.database.id;
  assert.ok((await run("db_list_tables", { databaseId }, "ben")).tables);
  assert.doesNotMatch(
    JSON.stringify(await run("db_list", {}, "ben")),
    /half-password|vault:/,
  );
  await assert.rejects(
    run("db_list_tables", { databaseId }, "ana"),
    /not found/,
  );
});
