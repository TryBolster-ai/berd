import {
  isDestructiveScript,
  isWriteScript,
  runDatabaseOp,
} from "./drivers.mjs";
import { publicDatabase, roleForDatabase } from "./store.mjs";

async function readSecrets(vault, db) {
  if (!db.secretHandle) return {};
  try {
    const raw = await vault.getSecretValue(db.secretHandle);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * MCP tools that let any Bolster HQ agent inspect and query connected databases
 * (MySQL, PostgreSQL, DynamoDB, Redis, SQLite) while strictly enforcing the caller's
 * own private ACLs, read-only mode, and destructive-statement confirmations.
 */
export function createDatabaseAgentTools({ store, vault }) {
  async function resolveDb(identifier, userId) {
    const visible = await store.listFor(userId);
    const key = String(identifier || "").trim();
    const hit =
      visible.find((d) => d.id === key) ??
      visible.find((d) => d.name.toLowerCase() === key.toLowerCase());
    if (!hit) {
      throw new Error(
        `Database "${key}" was not found or you do not have access to it.`,
      );
    }
    const role = roleForDatabase(hit, userId);
    if (!role) throw new Error("Access denied to this database.");
    return { db: hit, role };
  }

  return [
    {
      name: "db_list",
      description:
        "List all database connections (MySQL, PostgreSQL, DynamoDB, Redis, SQLite) that the current user has access to in Bolster HQ.",
      inputSchema: { type: "object", properties: {} },
      async run(_args, ctx = {}) {
        const list = await store.listFor(ctx.userId);
        return {
          databases: list.map((db) => publicDatabase(db, ctx.userId)),
        };
      },
    },
    {
      name: "db_list_tables",
      description:
        "List all tables, views, or Redis keyspaces in a connected Bolster HQ database.",
      inputSchema: {
        type: "object",
        properties: {
          databaseId: {
            type: "string",
            description:
              "Database id or connection name (e.g. cost-certified).",
          },
        },
        required: ["databaseId"],
      },
      async run(args = {}, ctx = {}) {
        const { db } = await resolveDb(args.databaseId, ctx.userId);
        const secrets = await readSecrets(vault, db);
        return runDatabaseOp(db, secrets, { type: "listTables" });
      },
    },
    {
      name: "db_browse_table",
      description:
        "Browse rows of a table or Redis keyspace pattern in a connected Bolster HQ database.",
      inputSchema: {
        type: "object",
        properties: {
          databaseId: { type: "string" },
          table: { type: "string" },
          limit: { type: "number" },
          offset: { type: "number" },
          orderBy: { type: "string" },
          orderDir: { type: "string", enum: ["asc", "desc"] },
        },
        required: ["databaseId", "table"],
      },
      async run(args = {}, ctx = {}) {
        const { db } = await resolveDb(args.databaseId, ctx.userId);
        const secrets = await readSecrets(vault, db);
        return runDatabaseOp(db, secrets, {
          type: "browseTable",
          table: args.table,
          limit: args.limit ?? 50,
          offset: args.offset ?? 0,
          orderBy: args.orderBy,
          orderDir: args.orderDir,
        });
      },
    },
    {
      name: "db_run_query",
      description:
        "Run a SQL, Redis, or DynamoDB script against a connected Bolster HQ database. Respects the caller's Viewer/Editor role, read-only mode, and blocks destructive statements unless confirmed=true.",
      inputSchema: {
        type: "object",
        properties: {
          databaseId: { type: "string" },
          script: { type: "string" },
          confirmed: {
            type: "boolean",
            description:
              "Must be true only after the user explicitly confirms a destructive statement.",
          },
        },
        required: ["databaseId", "script"],
      },
      async run(args = {}, ctx = {}) {
        const { db, role } = await resolveDb(args.databaseId, ctx.userId);
        const script = String(args.script || "").trim();
        if (!script) throw new Error("Query script is required.");
        if (
          isWriteScript(db.engine, script) &&
          (db.config?.readOnly || role === "viewer")
        ) {
          throw new Error(
            db.config?.readOnly
              ? "This database is in read-only mode."
              : "You have view-only access to this database.",
          );
        }
        if (isDestructiveScript(db.engine, script) && !args.confirmed) {
          throw new Error(
            "Destructive statement detected (DROP, TRUNCATE, FLUSH, or unqualified DELETE/UPDATE). Ask the user to confirm before passing confirmed=true.",
          );
        }
        const secrets = await readSecrets(vault, db);
        return runDatabaseOp(db, secrets, { type: "query", script });
      },
    },
  ];
}
