import { splitStatements } from "../shared/databases/statements.mjs";
import { refusal } from "./checks.mjs";
import { runDatabaseOp } from "./drivers.mjs";
import { runForLastTable } from "./run.mjs";
import {
  DB_ENGINES,
  newDatabaseId,
  publicDatabase,
  roleForDatabase,
} from "./store.mjs";

const reply = (status, body) => ({ status, body });
const refused = ({ status, ...body }) => reply(status, body);

const NAME_LENGTH = 80;
const cleanName = (name) => String(name).trim().slice(0, NAME_LENGTH);

export function createDatabaseRoutes({
  store,
  scripts,
  runs,
  secrets,
  readBody,
}) {
  /** `/databases/:id/scripts…`, all of it only for whoever made the script. */
  async function handleScripts({ req, db, role, personId, tail }) {
    const [scriptId, action, ...more] = tail.split("/").slice(1);
    if (more.length > 0) return null;
    const { method } = req;

    if (!scriptId) {
      if (method !== "POST") return null;
      const { id, createdAt, name, body } = await readBody(req);
      const script = await scripts.create({
        // Only what HQ itself gave a script before, to bring it back.
        id: /^script-[0-9a-f]{16}$/.test(id ?? "") ? id : undefined,
        createdAt: /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(createdAt ?? "")
          ? createdAt
          : undefined,
        databaseId: db.id,
        personId,
        name: cleanName(name ?? ""),
        body: String(body ?? ""),
      });
      // The id is somebody else's.
      if (!script) return reply(409, { error: "This script is already there" });
      return reply(201, { script });
    }

    const script = await scripts.get(scriptId, personId);
    if (script?.databaseId !== db.id)
      return reply(404, { error: "This script is no longer there" });

    if (action === "run" && method === "POST") {
      const { confirmed, body } = await readBody(req);
      // What is on the screen is what runs, also when it was not saved yet.
      if (typeof body === "string" && body !== script.body) {
        await scripts.update(script.id, { body });
        script.body = body;
      }
      const statements = splitStatements(db.engine, script.body);
      const no = refusal({ db, role, statements, confirmed });
      if (no) return refused(no);
      const lines = await runs.begin({ db, script, personId, statements });
      return lines
        ? { status: 200, lines }
        : reply(409, { error: "This script is already running" });
    }
    if (action) return null;

    if (method === "GET") return reply(200, { script });
    if (method === "PATCH") {
      const { name, body } = await readBody(req);
      await scripts.update(script.id, {
        name: name === undefined ? undefined : cleanName(name) || script.name,
        body: body === undefined ? undefined : String(body),
      });
      return reply(200, { ok: true });
    }
    if (method === "DELETE") {
      if (script.lastRun?.status === "running")
        return reply(409, {
          error: "This script is running. Delete it when it is done.",
        });
      await scripts.remove(script.id);
      // With its text, which the page does not have when it was never opened there.
      return reply(200, { script });
    }
    return null;
  }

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

    // GET /api/v1/databases/scripts: one's own, of every database one may still open
    if (req.method === "GET" && sub === "/scripts") {
      const open = new Set((await store.listFor(personId)).map((db) => db.id));
      const mine = await scripts.list(personId);
      return reply(200, {
        scripts: mine.filter((s) => open.has(s.databaseId)),
      });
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

    if (tail === "scripts" || tail.startsWith("scripts/"))
      return handleScripts({ req, db, role, personId, tail });

    // GET /api/v1/databases/:id/runs: one's own latest ones
    if (req.method === "GET" && tail === "runs")
      return reply(200, { runs: await scripts.runs(db.id, personId) });

    // POST /api/v1/databases/:id/query, from apps that do not have scripts yet
    if (req.method === "POST" && tail === "query") {
      const { script, confirmed } = await readBody(req);
      const statements = splitStatements(db.engine, script);
      const no = refusal({ db, role, statements, confirmed });
      if (no) return refused(no);
      try {
        return reply(
          200,
          await runForLastTable(db, await secrets.read(db), statements),
        );
      } catch (err) {
        return reply(400, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return null;
  };
}
