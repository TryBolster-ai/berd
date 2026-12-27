import {
  isDestructiveScript,
  isWriteScript,
  runDatabaseOp,
} from "./drivers.mjs";
import { DB_ENGINES, publicDatabase, roleForDatabase } from "./store.mjs";

const reply = (status, body) => ({ status, body });

async function readSecrets(vault, db) {
  if (!db.secretHandle) return {};
  try {
    const raw = await vault.getSecretValue(db.secretHandle);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function saveSecrets(vault, dbId, secrets, personId) {
  if (!secrets || Object.keys(secrets).length === 0) return null;
  const handle = `vault://databases/${dbId}`;
  await vault.setSecret({
    handle,
    provider: "database",
    value: JSON.stringify(secrets),
    updatedBy: personId,
  });
  return handle;
}

export function createDatabaseRoutes({ store, vault, readBody }) {
  return async function handleDatabaseRoute({ req, pathname, url, auth }) {
    if (!pathname.startsWith("/api/v1/databases")) return null;
    if (!auth?.userId) return reply(401, { error: "Sign in required" });
    const personId = auth.userId;
    const sub = pathname.slice("/api/v1/databases".length);

    // GET /api/v1/databases
    if (req.method === "GET" && (sub === "" || sub === "/")) {
      const list = await store.listFor(personId);
      return reply(200, {
        databases: list.map((db) => publicDatabase(db, personId)),
      });
    }

    // POST /api/v1/databases
    if (req.method === "POST" && (sub === "" || sub === "/")) {
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      const engine = String(body.engine || "mysql").trim();
      if (!name) return reply(400, { error: "Database name is required" });
      if (!DB_ENGINES.includes(engine)) {
        return reply(400, { error: `Unsupported engine: ${engine}` });
      }
      const created = await store.create({
        name,
        engine,
        config: body.config ?? {},
        secretHandle: null,
        ownerId: personId,
        visibility: body.visibility === "company" ? "company" : "private",
        members: Array.isArray(body.members) ? body.members : [],
      });
      if (body.secrets && Object.keys(body.secrets).length > 0) {
        const handle = await saveSecrets(
          vault,
          created.id,
          body.secrets,
          personId,
        );
        const updated = await store.update(created.id, {
          secretHandle: handle,
        });
        return reply(201, { database: publicDatabase(updated, personId) });
      }
      return reply(201, { database: publicDatabase(created, personId) });
    }

    const match = sub.match(/^\/([^/]+)(?:\/(.*))?$/);
    if (!match) return null;
    const dbId = decodeURIComponent(match[1]);
    const tail = match[2] || "";
    const db = await store.get(dbId);
    const role = roleForDatabase(db, personId);
    if (!db || !role) {
      return reply(404, { error: "Database not found" });
    }

    // PATCH /api/v1/databases/:id
    if (req.method === "PATCH" && tail === "") {
      if (role !== "owner") {
        return reply(403, { error: "Only the owner can edit this database" });
      }
      const body = await readBody(req);
      let secretHandle = db.secretHandle;
      if (body.secrets && Object.keys(body.secrets).length > 0) {
        const existing = await readSecrets(vault, db);
        secretHandle = await saveSecrets(
          vault,
          db.id,
          { ...existing, ...body.secrets },
          personId,
        );
      }
      const updated = await store.update(db.id, {
        ...(body.name !== undefined
          ? { name: String(body.name).trim() || db.name }
          : {}),
        ...(body.engine !== undefined && DB_ENGINES.includes(body.engine)
          ? { engine: body.engine }
          : {}),
        ...(body.config !== undefined ? { config: body.config } : {}),
        ...(body.visibility !== undefined
          ? { visibility: body.visibility }
          : {}),
        ...(body.members !== undefined ? { members: body.members } : {}),
        ...(body.savedQueries !== undefined
          ? { savedQueries: body.savedQueries }
          : {}),
        secretHandle,
      });
      return reply(200, { database: publicDatabase(updated, personId) });
    }

    // DELETE /api/v1/databases/:id
    if (req.method === "DELETE" && tail === "") {
      if (role !== "owner") {
        return reply(403, { error: "Only the owner can delete this database" });
      }
      if (db.secretHandle) {
        await vault.deleteSecret(db.secretHandle, personId).catch(() => {});
      }
      await store.remove(db.id);
      return reply(200, { ok: true });
    }

    // POST /api/v1/databases/:id/test
    if (req.method === "POST" && tail === "test") {
      try {
        const secrets = await readSecrets(vault, db);
        const result = await runDatabaseOp(db, secrets, { type: "test" });
        return reply(200, result);
      } catch (err) {
        return reply(400, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // GET /api/v1/databases/:id/tables
    if (req.method === "GET" && tail === "tables") {
      try {
        const secrets = await readSecrets(vault, db);
        const result = await runDatabaseOp(db, secrets, { type: "listTables" });
        return reply(200, result);
      } catch (err) {
        return reply(400, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // GET /api/v1/databases/:id/tables/:table
    const tableMatch = tail.match(/^tables\/(.+)$/);
    if (req.method === "GET" && tableMatch) {
      const table = decodeURIComponent(tableMatch[1]);
      try {
        const secrets = await readSecrets(vault, db);
        const result = await runDatabaseOp(db, secrets, {
          type: "browseTable",
          table,
          limit: url.searchParams.get("limit"),
          offset: url.searchParams.get("offset"),
          orderBy: url.searchParams.get("orderBy"),
          orderDir: url.searchParams.get("orderDir"),
        });
        return reply(200, result);
      } catch (err) {
        return reply(400, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // POST /api/v1/databases/:id/query
    if (req.method === "POST" && tail === "query") {
      const body = await readBody(req);
      const script = String(body.script || "").trim();
      if (!script) return reply(400, { error: "Query script is required" });
      const write = isWriteScript(db.engine, script);
      if (write && (db.config?.readOnly || role === "viewer")) {
        return reply(403, {
          error: db.config?.readOnly
            ? "This database connection is in read-only mode"
            : "You have view-only access to this database",
        });
      }
      if (isDestructiveScript(db.engine, script) && !body.confirmed) {
        return reply(409, {
          requiresConfirmation: true,
          error:
            "This script contains a destructive statement (DROP, TRUNCATE, FLUSH, or unqualified DELETE/UPDATE). Confirm before running.",
        });
      }
      try {
        const secrets = await readSecrets(vault, db);
        const result = await runDatabaseOp(db, secrets, {
          type: "query",
          script,
        });
        return reply(200, result);
      } catch (err) {
        return reply(400, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return null;
  };
}
