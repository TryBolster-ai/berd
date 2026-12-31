import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  changeMembers,
  COLLECTIONS,
  insertItem,
  loadCollection,
  SETTINGS,
} from "../workspace/collections.mjs";
import { splitAgentChats } from "../workspace/agentChats.mjs";
import { splitSharedConversations } from "../workspace/directMessages.mjs";
import { ensureAdmin } from "../auth/permissions.mjs";
import { addSqliteColumns, POSTGRES_COLUMNS } from "./addedColumns.mjs";
import { isCrossed } from "./errors.mjs";

/** Held while the tables are made. Any number does, as long as it stays the same. */
const SETUP_LOCK = 4152;
const MAX_TRIES = 3;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/* Applied in order at every start, so each must be safe to run again. */
const SCHEMA_FILES = [
  "schema.sql",
  "auth-schema.sql",
  "milestone2-schema.sql",
  "milestone3-schema.sql",
  "milestone5-schema.sql",
  "milestone6-schema.sql",
  "workflows-schema.sql",
  "mods-schema.sql",
  "models-schema.sql",
  "files-schema.sql",
  "workspace-schema.sql",
  "products-schema.sql",
  "stuff-schema.sql",
  "unified-ux-schema.sql",
];

function parseJson(raw, fallback) {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Translates `?` positional placeholders to Postgres `$1, $2, ...` when running on `pg`.
 */
function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

function stripSqlitePragmas(sql) {
  return sql
    .split("\n")
    .filter((line) => !line.trim().toUpperCase().startsWith("PRAGMA "))
    .join("\n");
}

/**
 * Unified async relational database adapter supporting:
 * - PostgreSQL (`DATABASE_URL=postgres://...`) for multi-instance cloud production
 * - SQLite 3 WAL (`node:sqlite`) for zero-config local development
 */
export class UnifiedDbAdapter {
  constructor({ databaseUrl, sqlitePath }) {
    this.databaseUrl = (databaseUrl || "").trim();
    this.sqlitePath = sqlitePath;
    this.engineKind = this.databaseUrl ? "postgres" : "sqlite";
    this.pgPool = null;
    this.sqlite = null;
    this.lastTransaction = Promise.resolve();
    // Added to a SELECT in a transaction, so that nobody else changes the row
    // before it ends. SQLite already allows one writer at a time.
    this.rowLock = "";
  }

  async init() {
    await this.createTables();
    await splitSharedConversations(this);
    await splitAgentChats(this);
    await ensureAdmin(this);
  }

  async createTables() {
    const schemas = SCHEMA_FILES.map((file) =>
      fs.readFileSync(path.join(__dirname, file), "utf8"),
    );

    if (this.engineKind === "postgres") {
      const pg = await import("pg");
      const Pool = pg.default?.Pool ?? pg.Pool;
      const needsTls =
        /sslmode=(require|verify-ca|verify-full)/i.test(this.databaseUrl) ||
        /rds\.amazonaws\.com/i.test(this.databaseUrl);
      let connStr = this.databaseUrl;
      if (needsTls && !/uselibpqcompat=/i.test(connStr)) {
        const parsed = new URL(connStr);
        parsed.searchParams.delete("sslmode");
        connStr = parsed.toString();
      }
      this.pgPool = new Pool({
        connectionString: connStr,
        ...(needsTls ? { ssl: { rejectUnauthorized: false } } : {}),
      });
      // An idle connection that drops would otherwise stop the server.
      this.pgPool.on("error", (err) => console.error("[db]", err.message));
      // One server at a time. During a deploy two start together, and Postgres
      // fails when both create the same table.
      await this.pgPool.query(
        [
          `SELECT pg_advisory_xact_lock(${SETUP_LOCK});`,
          ...schemas.map(stripSqlitePragmas),
          POSTGRES_COLUMNS,
        ].join("\n"),
      );
      return;
    }

    fs.mkdirSync(path.dirname(this.sqlitePath), { recursive: true });
    this.sqlite = new DatabaseSync(this.sqlitePath);
    this.sqlite.exec("PRAGMA journal_mode = WAL;");
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
    for (const sql of schemas) this.sqlite.exec(sql);
    addSqliteColumns(this.sqlite);
  }

  async close() {
    if (this.pgPool) {
      await this.pgPool.end();
      this.pgPool = null;
    }
    if (this.sqlite) {
      this.sqlite.close();
      this.sqlite = null;
    }
  }

  async queryAll(sql, params = []) {
    if (this.engineKind === "postgres") {
      const res = await this.pgPool.query(toPgSql(sql), params);
      return res.rows;
    }
    return this.sqlite.prepare(sql).all(...params);
  }

  async queryOne(sql, params = []) {
    const rows = await this.queryAll(sql, params);
    return rows[0] ?? null;
  }

  async exec(sql, params = []) {
    if (this.engineKind === "postgres") {
      await this.pgPool.query(toPgSql(sql), params);
      return;
    }
    if (params.length === 0) {
      this.sqlite.exec(sql);
    } else {
      this.sqlite.prepare(sql).run(...params);
    }
  }

  /** Runs `fn` as one step. It may run more than once, so it must only touch the
      database. */
  async transaction(fn) {
    if (this.engineKind === "postgres") {
      for (let tries = 1; ; tries++)
        try {
          return await this.pgTransaction(fn);
        } catch (err) {
          if (!isCrossed(err) || tries === MAX_TRIES) throw err;
        }
    }

    // One at a time: they share a connection, and a second BEGIN inside the first
    // used to fail when two people saved at once.
    const run = this.lastTransaction.then(async () => {
      this.sqlite.exec("BEGIN IMMEDIATE;");
      try {
        const out = await fn(this);
        this.sqlite.exec("COMMIT;");
        return out;
      } catch (err) {
        this.sqlite.exec("ROLLBACK;");
        throw err;
      }
    });
    this.lastTransaction = run.catch(() => {});
    return run;
  }

  async pgTransaction(fn) {
    const client = await this.pgPool.connect();
    let lost;
    try {
      await client.query("BEGIN");
      const query = (sql, params = []) => client.query(toPgSql(sql), params);
      const out = await fn({
        rowLock: " FOR UPDATE",
        queryAll: async (...args) => (await query(...args)).rows,
        queryOne: async (...args) => (await query(...args)).rows[0] ?? null,
        exec: async (...args) => {
          await query(...args);
        },
      });
      await client.query("COMMIT");
      return out;
    } catch (err) {
      // A connection that cannot even undo is not given to anyone else.
      await client.query("ROLLBACK").catch((e) => {
        lost = e;
      });
      throw err;
    } finally {
      client.release(lost);
    }
  }

  async hasWorkspaceData() {
    const row = await this.queryOne("SELECT COUNT(*) AS count FROM users");
    return Number(row?.count ?? 0) > 0;
  }

  async getStats() {
    const count = async (table) => {
      const row = await this.queryOne(`SELECT COUNT(*) AS count FROM ${table}`);
      return Number(row?.count ?? 0);
    };
    return {
      engine:
        this.engineKind === "postgres"
          ? "PostgreSQL (DATABASE_URL)"
          : "SQLite 3 (WAL · Postgres-compatible schema)",
      dbPath:
        this.engineKind === "postgres"
          ? this.databaseUrl.replace(/:\/\/[^@]+@/, "://***@")
          : this.sqlitePath,
      tables: {
        users: await count("users"),
        agents: await count("agents"),
        channels: await count("channels"),
        messages: await count("messages"),
        tasks: await count("tasks"),
        brainDocs: await count("brain_docs"),
        repositories: await count("repositories"),
        dashboards: await count("dashboards"),
        syncAudit: await count("sync_audit"),
        blobs: await count("blob_objects"),
        vaultSecrets: await count("vault_secrets"),
        routineRuns: await count("routine_runs"),
        ingestionEvents: await count("ingestion_events"),
        artifactRepos: await count("artifact_repos"),
        browserQaRuns: await count("browser_qa_runs"),
        designFrames: await count("design_frames"),
      },
    };
  }

  // ---------- Auth & Sessions ----------
  async setUserPassword(userId, passwordHash, salt) {
    const now = new Date().toISOString();
    await this.exec(
      `INSERT INTO user_credentials (user_id, password_hash, salt, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET password_hash = excluded.password_hash, salt = excluded.salt, updated_at = excluded.updated_at`,
      [userId, passwordHash, salt, now],
    );
  }

  async getUserCredential(userId) {
    return this.queryOne(
      "SELECT user_id, password_hash, salt FROM user_credentials WHERE user_id = ?",
      [userId],
    );
  }

  async createAuthSession(userId, ttlHours = 168) {
    const token = `bhq_${crypto.randomBytes(24).toString("hex")}`;
    const now = new Date();
    const expires = new Date(now.getTime() + ttlHours * 3600 * 1000);
    await this.exec(
      `INSERT INTO auth_sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
      [token, userId, now.toISOString(), expires.toISOString()],
    );
    return { token, userId, expiresAt: expires.toISOString() };
  }

  async getAuthSession(token) {
    if (!token) return null;
    // Only while the person is there: a sign-in that was under way when they were
    // removed used to leave a session that went on working.
    const row = await this.queryOne(
      `SELECT s.token, s.user_id, s.expires_at
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`,
      [token],
    );
    if (!row) return null;
    if (new Date(row.expires_at).getTime() < Date.now()) {
      await this.deleteAuthSession(token);
      return null;
    }
    return { token: row.token, userId: row.user_id, expiresAt: row.expires_at };
  }

  async deleteAuthSession(token) {
    await this.exec("DELETE FROM auth_sessions WHERE token = ?", [token]);
  }

  async findUserByIdentifier(identifier) {
    const clean = String(identifier || "")
      .trim()
      .toLowerCase();
    if (!clean) return null;
    const rows = await this.queryAll("SELECT * FROM users");
    return (
      rows.find(
        (u) =>
          u.id.toLowerCase() === clean ||
          (u.email || "").toLowerCase() === clean ||
          u.handle.toLowerCase() === clean ||
          u.handle.toLowerCase() === `@${clean}` ||
          u.name.toLowerCase() === clean,
      ) ?? null
    );
  }

  // ---------- Granular Row-Level CRUD ----------
  async upsertUser(p) {
    const now = new Date().toISOString();
    await this.exec(
      `INSERT INTO users (id, name, email, handle, role, initials, skin, hair, hair_style, shirt, glasses, activity, zone, channel_id, panel, panel_mode, pos_x, pos_y, online, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, email = excluded.email, handle = excluded.handle, role = excluded.role,
         initials = excluded.initials, activity = excluded.activity, zone = excluded.zone,
         pos_x = excluded.pos_x, pos_y = excluded.pos_y, online = excluded.online`,
      [
        p.id,
        p.name,
        p.email || "",
        p.handle,
        p.role || "Member",
        p.initials || p.name.slice(0, 2).toUpperCase(),
        p.skin || "#f2c9a6",
        p.hair || "#1c1a1b",
        p.avatarId || p.hairStyle || "short",
        p.shirt || "#084bff",
        p.glasses ? 1 : 0,
        p.activity || "Active in workspace",
        p.zone || "Engineering",
        p.channelId || null,
        p.panel || null,
        p.panelMode || null,
        Number(p.x ?? 120),
        Number(p.y ?? 120),
        p.online === false ? 0 : 1,
        now,
      ],
    );
  }

  async updateUserPresence(userId, { activity, channelId, online }) {
    const existing = await this.queryOne("SELECT * FROM users WHERE id = ?", [
      userId,
    ]);
    if (!existing) return null;
    const nextActivity =
      activity !== undefined ? String(activity) : existing.activity;
    const nextChannel =
      channelId !== undefined ? channelId : existing.channel_id;
    const nextOnline =
      online !== undefined ? (online ? 1 : 0) : existing.online;
    await this.exec(
      "UPDATE users SET activity = ?, channel_id = ?, online = ? WHERE id = ?",
      [nextActivity, nextChannel, nextOnline, userId],
    );
    return {
      userId,
      activity: nextActivity,
      channelId: nextChannel,
      online: Boolean(nextOnline),
    };
  }

  async getChannel(channelId) {
    const r = await this.queryOne("SELECT * FROM channels WHERE id = ?", [
      channelId,
    ]);
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      desc: r.description,
      private: Boolean(r.is_private),
      memberIds: parseJson(r.member_ids_json, []),
      agentIds: parseJson(r.agent_ids_json, []),
      unread: Number(r.unread),
      linkedRepos: parseJson(r.linked_repos_json, []),
      files: parseJson(r.files_json, []),
      memory: parseJson(r.memory_json, []),
    };
  }

  async upsertChannel(c) {
    const now = new Date().toISOString();
    await this.exec(
      `INSERT INTO channels (id, name, description, is_private, member_ids_json, agent_ids_json, unread, linked_repos_json, files_json, memory_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, description = excluded.description, is_private = excluded.is_private,
         member_ids_json = excluded.member_ids_json, agent_ids_json = excluded.agent_ids_json,
         unread = excluded.unread, linked_repos_json = excluded.linked_repos_json,
         files_json = excluded.files_json, memory_json = excluded.memory_json`,
      [
        c.id,
        c.name,
        c.desc || "",
        c.private ? 1 : 0,
        JSON.stringify(c.memberIds || []),
        JSON.stringify(c.agentIds || []),
        Number(c.unread ?? 0),
        JSON.stringify(c.linkedRepos || []),
        JSON.stringify(c.files || []),
        JSON.stringify(c.memory || []),
        now,
      ],
    );
  }

  /** Adds a message. One that is there already stays as it is, with the replies,
      reactions and marks it has gathered since. */
  async insertMessage(threadKey, m) {
    const row = await this.queryOne(
      "SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM messages WHERE thread_key = ?",
      [threadKey],
    );
    await this.addMessageRow(
      this,
      threadKey,
      m,
      Number(row?.max_order ?? -1) + 1,
    );
    return { ...m, threadKey };
  }

  async addMessageRow(db, threadKey, m, sortOrder) {
    await db.exec(
      `INSERT INTO messages (id, thread_key, author, badge, is_agent, time_label, body, card_json, steps_json, citations_json, reactions_json, replies_json, pinned, saved, edited, muted, reminder, task_id, delivery_status, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET delivery_status = excluded.delivery_status`,
      [
        m.id,
        threadKey,
        m.author,
        m.badge || "Member",
        m.isAgent ? 1 : 0,
        m.time || "Just now",
        m.text || "",
        m.card ? JSON.stringify(m.card) : null,
        m.steps ? JSON.stringify(m.steps) : null,
        m.citations ? JSON.stringify(m.citations) : null,
        JSON.stringify(m.reactions || []),
        JSON.stringify(m.replies || []),
        m.pinned ? 1 : 0,
        m.saved ? 1 : 0,
        m.edited ? 1 : 0,
        m.muted ? 1 : 0,
        m.reminder || null,
        m.taskId || null,
        m.deliveryStatus || "sent",
        sortOrder,
        new Date().toISOString(),
      ],
    );
  }

  async getMessage(msgId) {
    return this.queryOne("SELECT * FROM messages WHERE id = ?", [msgId]);
  }

  /** Writes only what changed. Writing the whole row back used to erase a reply
      that arrived during an edit. */
  async updateMessage(msgId, patch) {
    const flag = (value) => (value ? 1 : 0);
    const columns = {
      text: ["body"],
      pinned: ["pinned", flag],
      saved: ["saved", flag],
      edited: ["edited", flag],
      muted: ["muted", flag],
      reminder: ["reminder"],
      taskId: ["task_id"],
    };
    const changes = Object.entries(columns).filter(
      ([key]) => patch[key] !== undefined,
    );
    if (changes.length > 0)
      await this.exec(
        `UPDATE messages SET ${changes.map(([, [column]]) => `${column} = ?`).join(", ")} WHERE id = ?`,
        [
          ...changes.map(([key, [, toStored]]) =>
            toStored ? toStored(patch[key]) : patch[key],
          ),
          msgId,
        ],
      );
    return this.getMessage(msgId);
  }

  /** Changes a message's reactions while the row is held, so two people reacting
      at once are both counted. */
  async updateReactions(msgId, change) {
    return this.transaction(async (tx) => {
      const row = await tx.queryOne(
        `SELECT reactions_json FROM messages WHERE id = ?${tx.rowLock}`,
        [msgId],
      );
      const reactions = change(parseJson(row?.reactions_json, []));
      await tx.exec("UPDATE messages SET reactions_json = ? WHERE id = ?", [
        JSON.stringify(reactions),
        msgId,
      ]);
      return reactions;
    });
  }

  /** Adds a reply in one statement, so two sent at once are both kept. Sending
      the same reply again changes nothing. */
  async addReply(msgId, reply) {
    const known = JSON.stringify({ id: reply.id }).slice(1, -1);
    const next =
      this.engineKind === "postgres"
        ? "(replies_json::jsonb || jsonb_build_array(?::jsonb))::text"
        : "json_insert(replies_json, '$[#]', json(?))";
    // Postgres writes a space after each colon and SQLite does not.
    const stored = `REPLACE(replies_json, '": "', '":"')`;
    await this.exec(
      `UPDATE messages SET replies_json = ${next}
       WHERE id = ? AND REPLACE(${stored}, ?, '') = ${stored}`,
      [JSON.stringify(reply), msgId, known],
    );
  }

  async deleteMessage(msgId) {
    await this.exec("DELETE FROM messages WHERE id = ?", [msgId]);
  }

  /** Adds someone to every open channel, agent or repository. */
  async addToOpenPlaces(name, userId) {
    const collection = COLLECTIONS[name];
    const open = await this.queryAll(
      `SELECT id FROM ${collection.table} WHERE is_private = 0`,
    );
    for (const { id } of open)
      await this.transaction((tx) =>
        changeMembers(tx, collection, id, { add: [userId] }),
      );
  }

  async upsertTask(t) {
    const now = new Date().toISOString();
    const row = await this.queryOne(
      "SELECT COALESCE(MIN(sort_order), 1) AS min_order FROM tasks",
    );
    const sortOrder = Number(row?.min_order ?? 1) - 1;
    await this.exec(
      `INSERT INTO tasks (id, title, channel_id, assignee_id, due, status, source, sort_order, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title, channel_id = excluded.channel_id, assignee_id = excluded.assignee_id,
         due = excluded.due, status = excluded.status, source = excluded.source, updated_at = excluded.updated_at`,
      [
        t.id,
        t.title,
        t.channelId || null,
        t.assigneeId,
        t.due || "Today",
        t.status || "todo",
        t.source || "channel",
        sortOrder,
        now,
      ],
    );
    return t;
  }

  async replaceNotepadBlocks(ownerId, blocks) {
    await this.transaction(async (tx) => {
      await tx.exec("DELETE FROM notepad_blocks WHERE owner_id = ?", [ownerId]);
      for (let i = 0; i < blocks.length; i += 1) {
        const b = blocks[i];
        await tx.exec(
          `INSERT INTO notepad_blocks (id, owner_id, block_type, body, task_id, sort_order) VALUES (?, ?, ?, ?, ?, ?)`,
          [b.id, ownerId, b.type, b.text ?? null, b.taskId ?? null, i],
        );
      }
    });
  }

  async getMetaMap() {
    const rows = await this.queryAll("SELECT key, value FROM workspace_meta");
    const out = {};
    for (const r of rows) {
      out[r.key] = parseJson(r.value, r.value);
    }
    return out;
  }

  async setMeta(key, value, tx = this) {
    const now = new Date().toISOString();
    await tx.exec(
      `INSERT INTO workspace_meta (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), now],
    );
  }

  async loadWorkspaceSnapshot() {
    if (!(await this.hasWorkspaceData())) return null;
    const meta = await this.getMetaMap();

    const messages = {};
    for (const r of await this.queryAll(
      "SELECT * FROM messages ORDER BY thread_key ASC, sort_order ASC",
    )) {
      if (!messages[r.thread_key]) messages[r.thread_key] = [];
      messages[r.thread_key].push({
        id: r.id,
        author: r.author,
        badge: r.badge,
        isAgent: Boolean(r.is_agent),
        time: r.time_label,
        text: r.body,
        card: parseJson(r.card_json, undefined),
        steps: parseJson(r.steps_json, undefined),
        citations: parseJson(r.citations_json, undefined),
        reactions: parseJson(r.reactions_json, []),
        replies: parseJson(r.replies_json, []).map((reply) => ({
          ...reply,
          deliveryStatus: "sent",
        })),
        pinned: Boolean(r.pinned),
        saved: Boolean(r.saved),
        edited: Boolean(r.edited),
        muted: Boolean(r.muted),
        reminder: r.reminder || undefined,
        taskId: r.task_id || undefined,
        // What is stored here has arrived. A device waiting to send saves its copy
        // as "queued", which others used to see on messages that had reached them.
        deliveryStatus: "sent",
      });
    }

    const dailyNotepads = {};
    for (const r of await this.queryAll(
      "SELECT * FROM notepad_blocks ORDER BY owner_id ASC, sort_order ASC",
    )) {
      if (!dailyNotepads[r.owner_id]) dailyNotepads[r.owner_id] = [];
      dailyNotepads[r.owner_id].push({
        id: r.id,
        type: r.block_type,
        text: r.body ?? undefined,
        taskId: r.task_id ?? undefined,
      });
    }

    const shared = {};
    for (const [name, collection] of Object.entries(COLLECTIONS))
      shared[name] = await loadCollection(this, collection);

    const settings = Object.fromEntries(
      Object.entries(SETTINGS).map(([key, { fallback }]) => [
        key,
        meta[key] ?? fallback,
      ]),
    );

    return {
      version: Number(meta.version ?? 1),
      updatedAt: meta.updatedAt || new Date().toISOString(),
      isDemoData: Boolean(meta.isDemoData ?? false),
      theme: meta.theme || "dark",
      currentUserId: meta.currentUserId || shared.people[0]?.id || "owner",
      controlPlaneUrl: "",
      ...settings,
      ...shared,
      brainDocs: Object.fromEntries(shared.brainDocs.map((d) => [d.path, d])),
      messages,
      dailyNotepads,
    };
  }

  /**
   * Fills an empty workspace, or replaces one with `replace`. It deletes everything
   * first, so it is only for setting HQ up. Later changes go through
   * workspace/changes.mjs, one item at a time.
   *
   * Returns false, having changed nothing, when a workspace is already there.
   */
  async setUpWorkspace(snapshot, { replace = false } = {}) {
    const now = new Date();
    return this.transaction(async (tx) => {
      // So that two people setting it up at once cannot both find it empty.
      if (tx.rowLock) await tx.exec("LOCK TABLE users IN EXCLUSIVE MODE");
      if (!replace && (await tx.queryOne("SELECT id FROM users LIMIT 1")))
        return false;

      const meta = {
        version: snapshot.version ?? 1,
        updatedAt: now.toISOString(),
        isDemoData: Boolean(snapshot.isDemoData),
        currentUserId: snapshot.currentUserId || "",
      };
      for (const [key, { clean, fallback }] of Object.entries(SETTINGS))
        meta[key] = clean(snapshot[key] ?? fallback);
      for (const [key, value] of Object.entries(meta))
        await this.setMeta(key, value, tx);

      await tx.exec("DELETE FROM messages");
      await tx.exec("DELETE FROM notepad_blocks");
      for (const [name, collection] of Object.entries(COLLECTIONS)) {
        await tx.exec(`DELETE FROM ${collection.table}`);
        const items = Object.values(snapshot[name] ?? {});
        for (const [i, item] of items.entries()) {
          // A millisecond apart, because they are listed by when they were made.
          const at = new Date(now.getTime() + i).toISOString();
          await insertItem(tx, collection, item, {
            ...(collection.created ? { created_at: at } : {}),
            ...(collection.updated ? { updated_at: at } : {}),
            ...(collection.newestFirst ? { sort_order: i } : {}),
          });
        }
      }

      for (const [threadKey, list] of Object.entries(snapshot.messages || {}))
        for (const [i, m] of (list || []).entries())
          await this.addMessageRow(tx, threadKey, m, i);

      for (const [ownerId, blocks] of Object.entries(
        snapshot.dailyNotepads || {},
      ))
        for (const [i, b] of (blocks || []).entries())
          await tx.exec(
            `INSERT INTO notepad_blocks (id, owner_id, block_type, body, task_id, sort_order) VALUES (?, ?, ?, ?, ?, ?)`,
            [b.id, ownerId, b.type, b.text ?? null, b.taskId ?? null, i],
          );
      await ensureAdmin(tx);
      return true;
    });
  }

  async recordSyncAudit(mutation) {
    await this.exec(
      `INSERT INTO sync_audit (id, kind, payload_json, received_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, received_at = excluded.received_at`,
      [
        mutation.id || `sync-${Date.now()}`,
        mutation.kind || "unknown",
        JSON.stringify(mutation.payload || {}),
        new Date().toISOString(),
      ],
    );
  }
}
