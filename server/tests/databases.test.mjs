import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createDatabases } from "../databases/index.mjs";
import { isDestructiveScript, isWriteScript } from "../databases/drivers.mjs";

let tmpDir;
let targetDbPath;
let hqSqlite;
let databases;

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-db-test-"));
  targetDbPath = path.join(tmpDir, "sample.db");
  const sample = new DatabaseSync(targetDbPath);
  sample.exec(
    "CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO projects (name) VALUES ('Kitchen'), ('Deck');",
  );
  sample.close();

  hqSqlite = new DatabaseSync(":memory:");
  const adapter = {
    async execute(sql, params = []) {
      hqSqlite.prepare(sql).run(...params);
    },
    async query(sql, params = []) {
      return hqSqlite.prepare(sql).all(...params);
    },
    async queryOne(sql, params = []) {
      return hqSqlite.prepare(sql).get(...params) ?? null;
    },
  };
  const secrets = new Map();
  const vault = {
    async setSecret({ handle, value }) {
      secrets.set(handle, value);
    },
    async getSecretValue(handle) {
      return secrets.get(handle) ?? null;
    },
    async deleteSecret(handle) {
      secrets.delete(handle);
    },
  };
  databases = createDatabases({
    adapter,
    vault,
    readBody: async (req) => req._body ?? {},
  });
  await databases.ensureSchema();
});

after(() => {
  hqSqlite?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const call = (method, pathname, userId, body = {}) =>
  databases.handleRoute({
    req: { method, _body: body },
    pathname,
    url: new URL(`http://127.0.0.1${pathname}`),
    auth: { userId },
  });

test("enforces private per-person ACLs, read-only guards, destructive confirmations, and live queries", async () => {
  assert.equal(isWriteScript("mysql", "SELECT * FROM users"), false);
  assert.equal(isWriteScript("mysql", "DELETE FROM users WHERE id = 1"), true);
  assert.equal(isDestructiveScript("mysql", "DROP TABLE users"), true);
  assert.equal(isWriteScript("redis", "GET foo"), false);
  assert.equal(isWriteScript("redis", "FLUSHALL"), true);
  assert.equal(isDestructiveScript("redis", "FLUSHALL"), true);

  // 1. Owner creates a private SQLite database connection.
  const created = await call("POST", "/api/v1/databases", "mike", {
    name: "cost-certified",
    engine: "sqlite",
    config: { filePath: targetDbPath },
    visibility: "private",
  });
  assert.equal(created.status, 201);
  const dbId = created.body.database.id;

  // 2. Uninvited user cannot see or query it.
  const bobList = await call("GET", "/api/v1/databases", "bob");
  assert.equal(bobList.body.databases.length, 0);
  const bobTables = await call(
    "GET",
    `/api/v1/databases/${dbId}/tables`,
    "bob",
  );
  assert.equal(bobTables.status, 404);

  // 3. Owner shares with Bob as viewer (read-only).
  const shared = await call("PATCH", `/api/v1/databases/${dbId}`, "mike", {
    members: [{ personId: "bob", role: "viewer" }],
  });
  assert.equal(shared.status, 200);

  const tables = await call("GET", `/api/v1/databases/${dbId}/tables`, "bob");
  assert.equal(tables.status, 200);
  assert.deepEqual(
    tables.body.tables.map((t) => t.name),
    ["projects"],
  );

  const browse = await call(
    "GET",
    `/api/v1/databases/${dbId}/tables/projects`,
    "bob",
  );
  assert.equal(browse.status, 200);
  assert.equal(browse.body.rowCount, 2);

  // Viewer is blocked from writes.
  const blocked = await call("POST", `/api/v1/databases/${dbId}/query`, "bob", {
    script: "INSERT INTO projects (name) VALUES ('Fence')",
  });
  assert.equal(blocked.status, 403);

  // 4. Owner runs destructive query -> requires confirmation first.
  const needsConfirm = await call(
    "POST",
    `/api/v1/databases/${dbId}/query`,
    "mike",
    { script: "DROP TABLE projects" },
  );
  assert.equal(needsConfirm.status, 409);
  assert.equal(needsConfirm.body.requiresConfirmation, true);

  const confirmed = await call(
    "POST",
    `/api/v1/databases/${dbId}/query`,
    "mike",
    { script: "DROP TABLE projects", confirmed: true },
  );
  assert.equal(confirmed.status, 200);
});
