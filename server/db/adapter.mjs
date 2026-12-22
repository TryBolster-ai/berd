import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, "schema.sql");
const AUTH_SCHEMA_PATH = path.join(__dirname, "auth-schema.sql");
const M2_SCHEMA_PATH = path.join(__dirname, "milestone2-schema.sql");
const M3_SCHEMA_PATH = path.join(__dirname, "milestone3-schema.sql");
const M5_SCHEMA_PATH = path.join(__dirname, "milestone5-schema.sql");
const M6_SCHEMA_PATH = path.join(__dirname, "milestone6-schema.sql");
const WORKFLOWS_SCHEMA_PATH = path.join(__dirname, "workflows-schema.sql");
const MODS_SCHEMA_PATH = path.join(__dirname, "mods-schema.sql");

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
  }

  async init() {
    const baseSql = fs.readFileSync(SCHEMA_PATH, "utf8");
    const authSql = fs.readFileSync(AUTH_SCHEMA_PATH, "utf8");
    const m2Sql = fs.readFileSync(M2_SCHEMA_PATH, "utf8");
    const m3Sql = fs.readFileSync(M3_SCHEMA_PATH, "utf8");
    const m5Sql = fs.readFileSync(M5_SCHEMA_PATH, "utf8");
    const m6Sql = fs.readFileSync(M6_SCHEMA_PATH, "utf8");
    const workflowsSql = fs.readFileSync(WORKFLOWS_SCHEMA_PATH, "utf8");
    const modsSql = fs.readFileSync(MODS_SCHEMA_PATH, "utf8");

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
      const ddl = `${stripSqlitePragmas(baseSql)}\n${authSql}\n${m2Sql}\n${m3Sql}\n${m5Sql}\n${m6Sql}\n${workflowsSql}\n${modsSql}`;
      await this.pgPool.query(ddl);
      return;
    }

    fs.mkdirSync(path.dirname(this.sqlitePath), { recursive: true });
    this.sqlite = new DatabaseSync(this.sqlitePath);
    this.sqlite.exec("PRAGMA journal_mode = WAL;");
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
    this.sqlite.exec(baseSql);
    this.sqlite.exec(authSql);
    this.sqlite.exec(m2Sql);
    this.sqlite.exec(m3Sql);
    this.sqlite.exec(m5Sql);
    this.sqlite.exec(m6Sql);
    this.sqlite.exec(workflowsSql);
    this.sqlite.exec(modsSql);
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

  async transaction(fn) {
    if (this.engineKind === "postgres") {
      const client = await this.pgPool.connect();
      try {
        await client.query("BEGIN");
        const txAdapter = {
          queryAll: async (sql, params = []) =>
            (await client.query(toPgSql(sql), params)).rows,
          queryOne: async (sql, params = []) =>
            (await client.query(toPgSql(sql), params)).rows[0] ?? null,
          exec: async (sql, params = []) => {
            await client.query(toPgSql(sql), params);
          },
        };
        const out = await fn(txAdapter);
        await client.query("COMMIT");
        return out;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    this.sqlite.exec("BEGIN IMMEDIATE;");
    try {
      const out = await fn(this);
      this.sqlite.exec("COMMIT;");
      return out;
    } catch (err) {
      this.sqlite.exec("ROLLBACK;");
      throw err;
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
    const row = await this.queryOne(
      "SELECT token, user_id, expires_at FROM auth_sessions WHERE token = ?",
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

  async deleteUser(userId) {
    await this.exec("DELETE FROM auth_sessions WHERE user_id = ?", [userId]);
    await this.exec("DELETE FROM user_credentials WHERE user_id = ?", [userId]);
    await this.exec("DELETE FROM users WHERE id = ?", [userId]);
  }

  async updateDollPosition(kind, id, x, y) {
    const cx = Math.max(-50000, Math.min(50000, Math.round(Number(x) || 0)));
    const cy = Math.max(-50000, Math.min(50000, Math.round(Number(y) || 0)));
    if (kind === "person") {
      await this.exec("UPDATE users SET pos_x = ?, pos_y = ? WHERE id = ?", [
        cx,
        cy,
        id,
      ]);
    } else if (kind === "agent") {
      await this.exec("UPDATE agents SET pos_x = ?, pos_y = ? WHERE id = ?", [
        cx,
        cy,
        id,
      ]);
    }
    const now = new Date().toISOString();
    await this.exec(
      `INSERT INTO workspace_meta (key, value, updated_at) VALUES ('updatedAt', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [now, now],
    );
    return { kind, id, x: cx, y: cy, updatedAt: now };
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

  async deleteChannel(channelId) {
    await this.exec("DELETE FROM messages WHERE thread_key = ?", [channelId]);
    await this.exec("DELETE FROM channels WHERE id = ?", [channelId]);
  }

  async insertMessage(threadKey, m) {
    const now = new Date().toISOString();
    const row = await this.queryOne(
      "SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM messages WHERE thread_key = ?",
      [threadKey],
    );
    const sortOrder = Number(row?.max_order ?? -1) + 1;
    await this.exec(
      `INSERT INTO messages (id, thread_key, author, badge, is_agent, time_label, body, card_json, reactions_json, replies_json, pinned, saved, edited, muted, reminder, task_id, delivery_status, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         body = excluded.body, reactions_json = excluded.reactions_json, replies_json = excluded.replies_json,
         pinned = excluded.pinned, saved = excluded.saved, edited = excluded.edited,
         muted = excluded.muted, reminder = excluded.reminder, task_id = excluded.task_id,
         delivery_status = excluded.delivery_status`,
      [
        m.id,
        threadKey,
        m.author,
        m.badge || "Member",
        m.isAgent ? 1 : 0,
        m.time || "Just now",
        m.text || "",
        m.card ? JSON.stringify(m.card) : null,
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
        now,
      ],
    );
    return { ...m, threadKey };
  }

  async getMessage(msgId) {
    return this.queryOne("SELECT * FROM messages WHERE id = ?", [msgId]);
  }

  async updateMessage(msgId, patch) {
    const existing = await this.getMessage(msgId);
    if (!existing) return null;
    const nextText = patch.text !== undefined ? patch.text : existing.body;
    const nextReactions =
      patch.reactions !== undefined
        ? JSON.stringify(patch.reactions)
        : existing.reactions_json;
    const nextReplies =
      patch.replies !== undefined
        ? JSON.stringify(patch.replies)
        : existing.replies_json;
    await this.exec(
      `UPDATE messages SET
         body = ?, reactions_json = ?, replies_json = ?,
         pinned = ?, saved = ?, edited = ?, muted = ?, reminder = ?, task_id = ?, delivery_status = ?
       WHERE id = ?`,
      [
        nextText,
        nextReactions,
        nextReplies,
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned,
        patch.saved !== undefined ? (patch.saved ? 1 : 0) : existing.saved,
        patch.edited !== undefined ? (patch.edited ? 1 : 0) : existing.edited,
        patch.muted !== undefined ? (patch.muted ? 1 : 0) : existing.muted,
        patch.reminder !== undefined ? patch.reminder : existing.reminder,
        patch.taskId !== undefined ? patch.taskId : existing.task_id,
        patch.deliveryStatus ?? existing.delivery_status,
        msgId,
      ],
    );
    return this.getMessage(msgId);
  }

  async deleteMessage(msgId) {
    await this.exec("DELETE FROM messages WHERE id = ?", [msgId]);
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

  async deleteTask(taskId) {
    await this.exec("DELETE FROM tasks WHERE id = ?", [taskId]);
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

  async upsertBrainDoc(d) {
    await this.exec(
      `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, restricted, blob_json, summary, decisions_json, actions_json, git_commit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         repo_id = excluded.repo_id, title = excluded.title, folder = excluded.folder,
         updated_label = excluded.updated_label, acl = excluded.acl, restricted = excluded.restricted,
         summary = excluded.summary, git_commit = excluded.git_commit`,
      [
        d.path,
        d.repoId,
        d.title,
        d.folder || "General",
        d.updated || "Just now",
        d.acl || "All employees",
        d.restricted ? 1 : 0,
        d.blob ? JSON.stringify(d.blob) : null,
        d.summary || "",
        JSON.stringify(d.decisions || []),
        JSON.stringify(d.actions || []),
        d.gitCommit || "local",
      ],
    );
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

    const people = (
      await this.queryAll("SELECT * FROM users ORDER BY created_at ASC")
    ).map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email || "",
      handle: r.handle,
      role: r.role,
      initials: r.initials,
      skin: r.skin,
      hair: r.hair,
      hairStyle: String(r.hair_style || "").startsWith("gloopies-")
        ? "short"
        : r.hair_style,
      avatarId: String(r.hair_style || "").startsWith("gloopies-")
        ? r.hair_style
        : undefined,
      shirt: r.shirt,
      glasses: Boolean(r.glasses),
      activity: r.activity,
      zone: r.zone,
      channelId: r.channel_id || undefined,
      panel: r.panel || undefined,
      panelMode: r.panel_mode || undefined,
      x: Number(r.pos_x),
      y: Number(r.pos_y),
      online: Boolean(r.online),
    }));

    const agents = (await this.queryAll("SELECT * FROM agents")).map((r) => ({
      id: r.id,
      handle: r.handle,
      name: r.name,
      harness: r.harness,
      private: Boolean(r.is_private),
      memberIds: parseJson(r.member_ids_json, []),
      status: r.status,
      unread: Boolean(r.unread),
      task: r.task,
      x: Number(r.pos_x),
      y: Number(r.pos_y),
    }));

    const canvasWidgets = (
      await this.queryAll("SELECT * FROM canvas_widgets")
    ).map((r) => ({
      id: r.id,
      type: r.widget_type,
      x: Number(r.pos_x),
      y: Number(r.pos_y),
      title: r.title || undefined,
      body: r.body || undefined,
    }));

    const channels = (
      await this.queryAll("SELECT * FROM channels ORDER BY created_at ASC")
    ).map((r) => ({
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
    }));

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
        reactions: parseJson(r.reactions_json, []),
        replies: parseJson(r.replies_json, []),
        pinned: Boolean(r.pinned),
        saved: Boolean(r.saved),
        edited: Boolean(r.edited),
        muted: Boolean(r.muted),
        reminder: r.reminder || undefined,
        taskId: r.task_id || undefined,
        deliveryStatus: r.delivery_status || "sent",
      });
    }

    const tasks = (
      await this.queryAll("SELECT * FROM tasks ORDER BY sort_order ASC")
    ).map((r) => ({
      id: r.id,
      title: r.title,
      channelId: r.channel_id || null,
      assigneeId: r.assignee_id,
      due: r.due,
      status: r.status,
      source: r.source,
    }));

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

    const brainDocs = {};
    for (const r of await this.queryAll("SELECT * FROM brain_docs")) {
      brainDocs[r.path] = {
        path: r.path,
        repoId: r.repo_id,
        title: r.title,
        folder: r.folder,
        updated: r.updated_label,
        acl: r.acl,
        restricted: Boolean(r.restricted),
        blob: parseJson(r.blob_json, undefined),
        summary: r.summary,
        decisions: parseJson(r.decisions_json, []),
        actions: parseJson(r.actions_json, []),
        gitCommit: r.git_commit,
      };
    }

    const vcsConnections = (
      await this.queryAll("SELECT * FROM vcs_connections")
    ).map((r) => ({
      id: r.id,
      provider: r.provider,
      org: r.org,
      label: r.label,
      auth: r.auth,
      reposCount: Number(r.repos_count),
      isBrainHost: Boolean(r.is_brain_host),
      connected: Boolean(r.connected),
    }));

    const connectedRepos = (
      await this.queryAll("SELECT * FROM repositories")
    ).map((r) => ({
      id: r.id,
      name: r.name,
      vcsId: r.vcs_id,
      role: r.role,
      branch: r.branch,
      access: r.access,
      agents: r.agents,
      isBrain: Boolean(r.is_brain),
      private: Boolean(r.is_private),
      s3Prefix: r.s3_prefix || undefined,
      memberIds: parseJson(r.member_ids_json, []),
    }));

    const integrations = (
      await this.queryAll("SELECT * FROM integrations")
    ).map((r) => ({
      id: r.id,
      cls: r.cls,
      name: r.name,
      desc: r.description,
      connected: Boolean(r.connected),
    }));

    const subscriptions = (
      await this.queryAll("SELECT * FROM ai_subscriptions")
    ).map((r) => ({
      id: r.id,
      provider: r.provider,
      plan: r.plan,
      tier: r.tier,
      monthlySpend: Number(r.monthly_spend),
      monthlyCap: Number(r.monthly_cap),
      enabled: Boolean(r.enabled),
    }));

    const vaultHandles = (
      await this.queryAll("SELECT * FROM vault_handles")
    ).map((r) => ({
      id: r.id,
      handle: r.handle,
      scope: r.scope,
      allowedAgents: r.allowed_agents,
      authType: r.auth_type,
      lastUsed: r.last_used,
    }));

    const routines = (await this.queryAll("SELECT * FROM routines")).map(
      (r) => ({
        id: r.id,
        name: r.name,
        cron: r.cron,
        agent: r.agent,
        target: r.target,
        status: r.status,
        enabled: Boolean(r.enabled),
      }),
    );

    const dashboards = (await this.queryAll("SELECT * FROM dashboards")).map(
      (r) => ({
        id: r.id,
        name: r.name,
        repo: r.repo,
        owner: r.owner,
        updated: r.updated,
        template: r.template,
        widgets: parseJson(r.widgets_json, []),
      }),
    );

    const adTests = (await this.queryAll("SELECT * FROM ad_tests")).map(
      (r) => ({
        id: r.id,
        name: r.name,
        platform: r.platform,
        status: r.status,
        cpa: r.cpa,
        roas: r.roas,
        confidence: r.confidence,
        lift: r.lift,
      }),
    );

    const optimizerPlays = (
      await this.queryAll("SELECT * FROM optimizer_plays")
    ).map((r) => ({
      id: r.id,
      title: r.title,
      impact: r.impact,
      rationale: r.rationale,
      applied: Boolean(r.applied),
    }));

    return {
      version: Number(meta.version ?? 1),
      updatedAt: meta.updatedAt || new Date().toISOString(),
      companyName: meta.companyName || "Bolster HQ",
      isDemoData: Boolean(meta.isDemoData ?? false),
      theme: meta.theme || "dark",
      currentUserId: meta.currentUserId || people[0]?.id || "owner",
      controlPlaneUrl: meta.controlPlaneUrl || "",
      defaultMeetingProvider: meta.defaultMeetingProvider || "gmeet",
      autoRecordMeetings: Boolean(meta.autoRecordMeetings ?? true),
      meetingRetention: meta.meetingRetention || "never",
      emailRetention: meta.emailRetention || "never",
      emailIngressToS3: Boolean(meta.emailIngressToS3 ?? true),
      emailMonitorAutoTask: Boolean(meta.emailMonitorAutoTask ?? true),
      syncEmail: Boolean(meta.syncEmail ?? true),
      syncCalendar: Boolean(meta.syncCalendar ?? true),
      autoMatchMeetings: Boolean(meta.autoMatchMeetings ?? true),
      nextTaskNum: Number(meta.nextTaskNum ?? 101),
      people,
      agents,
      canvasWidgets,
      channels,
      messages,
      tasks,
      dailyNotepads,
      brainDocs,
      vcsConnections,
      connectedRepos,
      integrations,
      subscriptions,
      vaultHandles,
      routines,
      dashboards,
      adTests,
      optimizerPlays,
    };
  }

  async saveWorkspaceSnapshot(snapshot) {
    const now = new Date().toISOString();
    await this.transaction(async (tx) => {
      const metaFields = [
        ["version", snapshot.version ?? 1],
        ["updatedAt", now],
        ["companyName", snapshot.companyName || "Bolster HQ"],
        ["isDemoData", Boolean(snapshot.isDemoData)],
        ["theme", snapshot.theme || "dark"],
        ["currentUserId", snapshot.currentUserId || ""],
        ["controlPlaneUrl", snapshot.controlPlaneUrl || ""],
        ["defaultMeetingProvider", snapshot.defaultMeetingProvider || "gmeet"],
        ["autoRecordMeetings", Boolean(snapshot.autoRecordMeetings)],
        ["meetingRetention", snapshot.meetingRetention || "never"],
        ["emailRetention", snapshot.emailRetention || "never"],
        ["emailIngressToS3", Boolean(snapshot.emailIngressToS3)],
        ["emailMonitorAutoTask", Boolean(snapshot.emailMonitorAutoTask)],
        ["syncEmail", Boolean(snapshot.syncEmail)],
        ["syncCalendar", Boolean(snapshot.syncCalendar)],
        ["autoMatchMeetings", Boolean(snapshot.autoMatchMeetings)],
        ["nextTaskNum", Number(snapshot.nextTaskNum ?? 101)],
      ];
      for (const [k, v] of metaFields) {
        await this.setMeta(k, v, tx);
      }

      const tables = [
        "users",
        "agents",
        "canvas_widgets",
        "channels",
        "messages",
        "tasks",
        "notepad_blocks",
        "brain_docs",
        "vcs_connections",
        "repositories",
        "integrations",
        "ai_subscriptions",
        "vault_handles",
        "routines",
        "dashboards",
        "ad_tests",
        "optimizer_plays",
      ];
      for (const t of tables) {
        await tx.exec(`DELETE FROM ${t}`);
      }

      for (const p of snapshot.people || []) {
        await tx.exec(
          `INSERT INTO users (id, name, email, handle, role, initials, skin, hair, hair_style, shirt, glasses, activity, zone, channel_id, panel, panel_mode, pos_x, pos_y, online, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id,
            p.name,
            p.email || "",
            p.handle,
            p.role,
            p.initials,
            p.skin || "#f2c9a6",
            p.hair || "#1c1a1b",
            p.avatarId || p.hairStyle || "short",
            p.shirt || "#084bff",
            p.glasses ? 1 : 0,
            p.activity || "Online",
            p.zone || "Engineering",
            p.channelId || null,
            p.panel || null,
            p.panelMode || null,
            Number(p.x ?? 120),
            Number(p.y ?? 120),
            p.online ? 1 : 0,
            now,
          ],
        );
      }

      for (const a of snapshot.agents || []) {
        await tx.exec(
          `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json, status, unread, task, pos_x, pos_y)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            a.id,
            a.handle,
            a.name,
            a.harness,
            a.private ? 1 : 0,
            JSON.stringify(a.memberIds || []),
            a.status || "idle",
            a.unread ? 1 : 0,
            a.task || "Ready",
            Number(a.x ?? 220),
            Number(a.y ?? 120),
          ],
        );
      }

      for (const w of snapshot.canvasWidgets || []) {
        await tx.exec(
          `INSERT INTO canvas_widgets (id, widget_type, pos_x, pos_y, title, body) VALUES (?, ?, ?, ?, ?, ?)`,
          [
            w.id,
            w.type,
            Number(w.x ?? 450),
            Number(w.y ?? 260),
            w.title || null,
            w.body || null,
          ],
        );
      }

      for (const c of snapshot.channels || []) {
        await tx.exec(
          `INSERT INTO channels (id, name, description, is_private, member_ids_json, agent_ids_json, unread, linked_repos_json, files_json, memory_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

      for (const [threadKey, list] of Object.entries(snapshot.messages || {})) {
        for (let idx = 0; idx < (list || []).length; idx += 1) {
          const m = list[idx];
          await tx.exec(
            `INSERT INTO messages (id, thread_key, author, badge, is_agent, time_label, body, card_json, reactions_json, replies_json, pinned, saved, edited, muted, reminder, task_id, delivery_status, sort_order, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              m.id,
              threadKey,
              m.author,
              m.badge || "Member",
              m.isAgent ? 1 : 0,
              m.time || "Just now",
              m.text || "",
              m.card ? JSON.stringify(m.card) : null,
              JSON.stringify(m.reactions || []),
              JSON.stringify(m.replies || []),
              m.pinned ? 1 : 0,
              m.saved ? 1 : 0,
              m.edited ? 1 : 0,
              m.muted ? 1 : 0,
              m.reminder || null,
              m.taskId || null,
              m.deliveryStatus || "sent",
              idx,
              now,
            ],
          );
        }
      }

      for (let idx = 0; idx < (snapshot.tasks || []).length; idx += 1) {
        const t = snapshot.tasks[idx];
        await tx.exec(
          `INSERT INTO tasks (id, title, channel_id, assignee_id, due, status, source, sort_order, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            t.id,
            t.title,
            t.channelId || null,
            t.assigneeId,
            t.due || "Today",
            t.status || "todo",
            t.source || "channel",
            idx,
            now,
          ],
        );
      }

      for (const [ownerId, blocks] of Object.entries(
        snapshot.dailyNotepads || {},
      )) {
        for (let idx = 0; idx < (blocks || []).length; idx += 1) {
          const b = blocks[idx];
          await tx.exec(
            `INSERT INTO notepad_blocks (id, owner_id, block_type, body, task_id, sort_order) VALUES (?, ?, ?, ?, ?, ?)`,
            [b.id, ownerId, b.type, b.text ?? null, b.taskId ?? null, idx],
          );
        }
      }

      for (const d of Object.values(snapshot.brainDocs || {})) {
        await tx.exec(
          `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, restricted, blob_json, summary, decisions_json, actions_json, git_commit)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            d.path,
            d.repoId,
            d.title,
            d.folder || "General",
            d.updated || "Just now",
            d.acl || "All employees",
            d.restricted ? 1 : 0,
            d.blob ? JSON.stringify(d.blob) : null,
            d.summary || "",
            JSON.stringify(d.decisions || []),
            JSON.stringify(d.actions || []),
            d.gitCommit || "local",
          ],
        );
      }

      for (const v of snapshot.vcsConnections || []) {
        await tx.exec(
          `INSERT INTO vcs_connections (id, provider, org, label, auth, repos_count, is_brain_host, connected) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            v.id,
            v.provider,
            v.org,
            v.label,
            v.auth,
            Number(v.reposCount ?? 0),
            v.isBrainHost ? 1 : 0,
            v.connected ? 1 : 0,
          ],
        );
      }

      for (const r of snapshot.connectedRepos || []) {
        await tx.exec(
          `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, s3_prefix, member_ids_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            r.id,
            r.name,
            r.vcsId,
            r.role,
            r.branch || "main",
            r.access,
            r.agents || "",
            r.isBrain ? 1 : 0,
            r.private ? 1 : 0,
            r.s3Prefix || null,
            JSON.stringify(r.memberIds || []),
          ],
        );
      }

      for (const i of snapshot.integrations || []) {
        await tx.exec(
          `INSERT INTO integrations (id, cls, name, description, connected) VALUES (?, ?, ?, ?, ?)`,
          [i.id, i.cls, i.name, i.desc || "", i.connected ? 1 : 0],
        );
      }

      for (const s of snapshot.subscriptions || []) {
        await tx.exec(
          `INSERT INTO ai_subscriptions (id, provider, plan, tier, monthly_spend, monthly_cap, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            s.id,
            s.provider,
            s.plan,
            s.tier,
            Number(s.monthlySpend ?? 0),
            Number(s.monthlyCap ?? 500),
            s.enabled ? 1 : 0,
          ],
        );
      }

      for (const v of snapshot.vaultHandles || []) {
        await tx.exec(
          `INSERT INTO vault_handles (id, handle, scope, allowed_agents, auth_type, last_used) VALUES (?, ?, ?, ?, ?, ?)`,
          [v.id, v.handle, v.scope, v.allowedAgents, v.authType, v.lastUsed],
        );
      }

      for (const r of snapshot.routines || []) {
        await tx.exec(
          `INSERT INTO routines (id, name, cron, agent, target, status, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            r.id,
            r.name,
            r.cron,
            r.agent,
            r.target,
            r.status,
            r.enabled ? 1 : 0,
          ],
        );
      }

      for (const d of snapshot.dashboards || []) {
        await tx.exec(
          `INSERT INTO dashboards (id, name, repo, owner, updated, template, widgets_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            d.id,
            d.name,
            d.repo,
            d.owner,
            d.updated,
            d.template,
            JSON.stringify(d.widgets || []),
          ],
        );
      }

      for (const a of snapshot.adTests || []) {
        await tx.exec(
          `INSERT INTO ad_tests (id, name, platform, status, cpa, roas, confidence, lift) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            a.id,
            a.name,
            a.platform,
            a.status,
            a.cpa,
            a.roas,
            a.confidence,
            a.lift,
          ],
        );
      }

      for (const p of snapshot.optimizerPlays || []) {
        await tx.exec(
          `INSERT INTO optimizer_plays (id, title, impact, rationale, applied) VALUES (?, ?, ?, ?, ?)`,
          [p.id, p.title, p.impact, p.rationale, p.applied ? 1 : 0],
        );
      }
    });
    return now;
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
