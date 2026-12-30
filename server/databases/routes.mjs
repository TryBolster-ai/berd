import {
  isDestructiveScript,
  isWriteScript,
  runDatabaseOp,
} from "./drivers.mjs";
import {
  DB_ENGINES,
  newDatabaseId,
  publicDatabase,
  roleForDatabase,
} from "./store.mjs";

const reply = (status, body) => ({ status, body });

export function createDatabaseRoutes({ store, secrets, readBody }) {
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
      /* The password first, so that a database is in the list only when HQ can also
         open it. It was the other way round, and each try that failed on the password
         left one more entry behind that could never connect. */
      const id = newDatabaseId();
      const secretHandle = await secrets.save(id, body.secrets, personId);
      try {
        const created = await store.create({
          id,
          name,
          engine,
          config: body.config ?? {},
          secretHandle,
          ownerId: personId,
          visibility: body.visibility === "company" ? "company" : "private",
          members: Array.isArray(body.members) ? body.members : [],
        });
        return reply(201, { database: publicDatabase(created, personId) });
      } catch (err) {
        await secrets.remove(secretHandle, personId);
        throw err;
      }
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
      const secretHandle = await secrets.change(db, body.secrets, personId);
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
      // First, and not when it fails: nobody could remove the password after that.
      await secrets.remove(db.secretHandle, personId);
      await store.remove(db.id);
      return reply(200, { ok: true });
    }

    // POST /api/v1/databases/:id/test
    if (req.method === "POST" && tail === "test") {
      try {
        const result = await runDatabaseOp(db, await secrets.read(db), {
          type: "test",
        });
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
        const result = await runDatabaseOp(db, await secrets.read(db), {
          type: "listTables",
        });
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
        const result = await runDatabaseOp(db, await secrets.read(db), {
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
        const result = await runDatabaseOp(db, await secrets.read(db), {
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
