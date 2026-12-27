import crypto from "node:crypto";
import { ModError } from "./errors.mjs";

const TABLE_NAME = /^[a-z][a-z0-9_]{0,47}$/;
const MAX_ROW_BYTES = 50_000;
const MAX_ROWS_PER_SPACE = 10_000;
const MAX_TOTAL_BYTES = 10_000_000;
const MAX_LIST_LIMIT = 1_000;

const nowIso = () => new Date().toISOString();

function checkTable(raw) {
  const name = String(raw ?? "").trim();
  if (!TABLE_NAME.test(name)) {
    throw new ModError(
      `Invalid table name "${name}". Use lowercase letters, digits, and underscores (starting with a letter).`,
    );
  }
  return name;
}

function checkRowId(raw) {
  const id = String(raw ?? "")
    .trim()
    .slice(0, 160);
  if (!id) throw new ModError("Row id cannot be empty");
  return id;
}

function parseData(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ModError("A table row must be a plain JSON object");
  }
  const clean = { ...raw };
  delete clean._createdAt;
  delete clean._updatedAt;
  return clean;
}

function hydrate(row) {
  let data = {};
  try {
    const parsed = JSON.parse(row.data_json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      data = parsed;
    }
  } catch {
    data = {};
  }
  return {
    ...data,
    id: row.row_id,
    _createdAt: row.created_at,
    _updatedAt: row.updated_at,
  };
}

function matchesWhere(item, where) {
  if (!where || typeof where !== "object") return true;
  for (const [key, expected] of Object.entries(where)) {
    if (item[key] !== expected) return false;
  }
  return true;
}

function compareValues(a, b) {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

/**
 * Structured database tables for Bolster HQ mods so anyone can build full-stack mini-apps
 * (dashboards, retention trackers, cron snapshots) without touching HQ's core schema.
 *
 * `space` isolates a published mod from each author's unpublished draft.
 */
export function createTables({ db }) {
  const checkRoom = async (space, table, rowId, json) => {
    if (json.length > MAX_ROW_BYTES) {
      throw new ModError("That row is too large to store (max 50 KB)");
    }
    const stats = await db.queryOne(
      `SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data_json)), 0) AS size
       FROM hq_mod_rows
       WHERE mod_id = ? AND NOT (table_name = ? AND row_id = ?)`,
      [space, table, rowId],
    );
    if (
      Number(stats?.n ?? 0) >= MAX_ROWS_PER_SPACE ||
      Number(stats?.size ?? 0) + json.length > MAX_TOTAL_BYTES
    ) {
      throw new ModError("This mod has reached its table storage limit");
    }
  };

  return {
    /** Lists every table in this mod space with row count and last update time. */
    async names(space) {
      const rows = await db.queryAll(
        `SELECT table_name, COUNT(*) AS count, MAX(updated_at) AS updated_at
         FROM hq_mod_rows
         WHERE mod_id = ?
         GROUP BY table_name
         ORDER BY table_name ASC`,
        [space],
      );
      return rows.map((r) => ({
        name: r.table_name,
        count: Number(r.count ?? 0),
        updatedAt: r.updated_at ?? "",
      }));
    },

    async get(space, table, id) {
      const t = checkTable(table);
      const rid = checkRowId(id);
      const row = await db.queryOne(
        `SELECT row_id, data_json, created_at, updated_at
         FROM hq_mod_rows
         WHERE mod_id = ? AND table_name = ? AND row_id = ?`,
        [space, t, rid],
      );
      return row ? hydrate(row) : null;
    },

    async list(space, table, query = {}) {
      const t = checkTable(table);
      const rows = await db.queryAll(
        `SELECT row_id, data_json, created_at, updated_at
         FROM hq_mod_rows
         WHERE mod_id = ? AND table_name = ?
         ORDER BY updated_at DESC`,
        [space, t],
      );
      let items = rows.map(hydrate);
      if (query?.where && typeof query.where === "object") {
        items = items.filter((item) => matchesWhere(item, query.where));
      }
      const total = items.length;
      if (query?.orderBy) {
        const field = String(query.orderBy);
        const dir = query.desc === false ? 1 : -1;
        items.sort((a, b) => compareValues(a[field], b[field]) * dir);
      }
      const offset = Math.max(0, Number(query?.offset ?? 0) || 0);
      const limit = Math.min(
        MAX_LIST_LIMIT,
        Math.max(1, Number(query?.limit ?? 200) || 200),
      );
      return { rows: items.slice(offset, offset + limit), total };
    },

    async count(space, table, where) {
      const t = checkTable(table);
      if (!where || typeof where !== "object" || !Object.keys(where).length) {
        const row = await db.queryOne(
          "SELECT COUNT(*) AS n FROM hq_mod_rows WHERE mod_id = ? AND table_name = ?",
          [space, t],
        );
        return Number(row?.n ?? 0);
      }
      const { total } = await this.list(space, t, { where, limit: 1 });
      return total;
    },

    async insert(space, table, raw) {
      const t = checkTable(table);
      const clean = parseData(raw);
      const rid = clean.id ? checkRowId(clean.id) : crypto.randomUUID();
      clean.id = rid;
      const json = JSON.stringify(clean);
      await checkRoom(space, t, rid, json);
      const now = nowIso();
      await db.exec(
        `INSERT INTO hq_mod_rows (mod_id, table_name, row_id, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [space, t, rid, json, now, now],
      );
      return { ...clean, id: rid, _createdAt: now, _updatedAt: now };
    },

    async upsert(space, table, id, raw) {
      const t = checkTable(table);
      const rid = checkRowId(id);
      const clean = parseData(raw);
      clean.id = rid;
      const json = JSON.stringify(clean);
      await checkRoom(space, t, rid, json);
      const now = nowIso();
      await db.exec(
        `INSERT INTO hq_mod_rows (mod_id, table_name, row_id, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(mod_id, table_name, row_id)
         DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
        [space, t, rid, json, now, now],
      );
      return this.get(space, t, rid);
    },

    async delete(space, table, id) {
      const t = checkTable(table);
      const rid = checkRowId(id);
      await db.exec(
        "DELETE FROM hq_mod_rows WHERE mod_id = ? AND table_name = ? AND row_id = ?",
        [space, t, rid],
      );
    },

    async clear(space, table) {
      if (table) {
        const t = checkTable(table);
        await db.exec(
          "DELETE FROM hq_mod_rows WHERE mod_id = ? AND table_name = ?",
          [space, t],
        );
      } else {
        await db.exec("DELETE FROM hq_mod_rows WHERE mod_id = ?", [space]);
      }
    },
  };
}
