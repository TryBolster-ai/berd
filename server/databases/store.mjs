import crypto from "node:crypto";
import { forgetPlaces } from "../stuff/forget.mjs";
import { ensureScriptsSchema, forgetScripts } from "./scripts.mjs";

export const DB_ENGINES = ["mysql", "postgres", "sqlite", "dynamodb", "redis"];

/** Ensures the `hq_databases` table exists on both SQLite and PostgreSQL without
    requiring a manual migration. */
export async function ensureDatabasesSchema(adapter) {
  await adapter.exec(`
    CREATE TABLE IF NOT EXISTS hq_databases (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      engine TEXT NOT NULL,
      config_json TEXT NOT NULL,
      secret_handle TEXT,
      owner_id TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'private',
      members_json TEXT NOT NULL DEFAULT '[]',
      saved_queries_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await ensureScriptsSchema(adapter);
}

function toDatabase(row) {
  if (!row) return null;
  let config = {};
  let members = [];
  let savedQueries = [];
  try {
    config = JSON.parse(row.config_json || "{}");
  } catch {
    config = {};
  }
  try {
    members = JSON.parse(row.members_json || "[]");
  } catch {
    members = [];
  }
  try {
    savedQueries = JSON.parse(row.saved_queries_json || "[]");
  } catch {
    savedQueries = [];
  }
  return {
    id: row.id,
    name: row.name,
    engine: row.engine,
    config,
    secretHandle: row.secret_handle || null,
    ownerId: row.owner_id,
    visibility: row.visibility === "company" ? "company" : "private",
    members: Array.isArray(members) ? members : [],
    savedQueries: Array.isArray(savedQueries) ? savedQueries : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Computes a person's effective role on a database connection:
    - `owner`: creator (can edit settings, share, delete, run scripts)
    - `editor`: explicitly granted editor, or company-wide access
    - `viewer`: explicitly granted viewer (read-only)
    - `null`: no access (hidden from Stuff and refused on every route) */
export function roleForDatabase(db, personId) {
  if (!db || !personId) return null;
  if (db.ownerId === personId) return "owner";
  const member = db.members.find((m) => m.personId === personId);
  if (member) return member.role === "editor" ? "editor" : "viewer";
  if (db.visibility === "company") return "editor";
  return null;
}

/** Strips internal secretHandle before sending to the client. */
export function publicDatabase(db, personId) {
  const role = roleForDatabase(db, personId);
  const { secretHandle: _secretHandle, ...rest } = db;
  return {
    ...rest,
    role,
    hasSecrets: Boolean(db.secretHandle),
  };
}

/** Made before the database is stored, because its password is kept under it first. */
export const newDatabaseId = () =>
  `db-${crypto.randomBytes(8).toString("hex")}`;

export function createDatabaseStore(adapter) {
  return {
    async listFor(personId) {
      const rows = await adapter.queryAll(
        "SELECT * FROM hq_databases ORDER BY updated_at DESC",
      );
      return rows
        .map(toDatabase)
        .filter((db) => roleForDatabase(db, personId) !== null);
    },

    async get(id) {
      const row = await adapter.queryOne(
        "SELECT * FROM hq_databases WHERE id = ?",
        [id],
      );
      return toDatabase(row);
    },

    async create({
      id,
      name,
      engine,
      config,
      secretHandle,
      ownerId,
      visibility = "private",
      members = [],
    }) {
      const now = new Date().toISOString();
      await adapter.exec(
        `INSERT INTO hq_databases
          (id, name, engine, config_json, secret_handle, owner_id, visibility, members_json, saved_queries_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
        [
          id,
          name,
          engine,
          JSON.stringify(config ?? {}),
          secretHandle ?? null,
          ownerId,
          visibility === "company" ? "company" : "private",
          JSON.stringify(members ?? []),
          now,
          now,
        ],
      );
      return this.get(id);
    },

    async update(id, patch) {
      const existing = await this.get(id);
      if (!existing) return null;
      const now = new Date().toISOString();
      const next = {
        name: patch.name !== undefined ? patch.name : existing.name,
        engine: patch.engine !== undefined ? patch.engine : existing.engine,
        config: patch.config !== undefined ? patch.config : existing.config,
        secretHandle:
          patch.secretHandle !== undefined
            ? patch.secretHandle
            : existing.secretHandle,
        visibility:
          patch.visibility !== undefined
            ? patch.visibility === "company"
              ? "company"
              : "private"
            : existing.visibility,
        members: patch.members !== undefined ? patch.members : existing.members,
        savedQueries:
          patch.savedQueries !== undefined
            ? patch.savedQueries
            : existing.savedQueries,
      };
      await adapter.exec(
        `UPDATE hq_databases
         SET name = ?, engine = ?, config_json = ?, secret_handle = ?, visibility = ?, members_json = ?, saved_queries_json = ?, updated_at = ?
         WHERE id = ?`,
        [
          next.name,
          next.engine,
          JSON.stringify(next.config),
          next.secretHandle,
          next.visibility,
          JSON.stringify(next.members),
          JSON.stringify(next.savedQueries),
          now,
          id,
        ],
      );
      return this.get(id);
    },

    async remove(id) {
      await adapter.transaction(async (tx) => {
        await forgetPlaces(tx, [`database:${id}`]);
        await forgetScripts(tx, id);
        await tx.exec("DELETE FROM hq_databases WHERE id = ?", [id]);
      });
    },
  };
}
