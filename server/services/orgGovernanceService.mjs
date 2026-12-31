import crypto from "node:crypto";

export const RISK_TIERS = ["read", "internal", "external", "financial"];

const DEFAULT_POLICY = {
  read: "auto",
  internal: "auto",
  external: "ask",
  financial: "ask",
};

/**
 * Walks the live Org Chart reporting chain upward from an agent or person until
 * reaching the nearest human owner. Cycle-safe so a broken wire never loops.
 */
export function resolveEscalationPath(workspace, originId) {
  const people = Array.isArray(workspace?.people) ? workspace.people : [];
  const agents = Array.isArray(workspace?.agents) ? workspace.agents : [];

  const lookup = (rawId) => {
    const clean = String(rawId || "")
      .replace(/^@/, "")
      .trim();
    const person = people.find(
      (p) => p.id === clean || p.handle.replace(/^@/, "") === clean,
    );
    if (person) {
      return {
        id: person.id,
        kind: "person",
        name: person.name,
        reportsTo: person.reportsTo || null,
      };
    }
    const agent = agents.find(
      (a) => a.id === clean || a.handle.replace(/^@/, "") === clean,
    );
    if (agent) {
      return {
        id: agent.id,
        kind: "agent",
        name: agent.handle || agent.name,
        reportsTo: agent.reportsTo || null,
      };
    }
    return null;
  };

  const path = [];
  const seen = new Set();
  let cur = lookup(originId);

  while (cur && !seen.has(`${cur.kind}:${cur.id}`)) {
    seen.add(`${cur.kind}:${cur.id}`);
    path.push({ id: cur.id, kind: cur.kind, name: cur.name });
    if (cur.kind === "person") {
      return { path, ownerId: cur.id, ownerName: cur.name };
    }
    cur = cur.reportsTo ? lookup(cur.reportsTo) : null;
  }

  // Fallback to the top-level root person (CEO / first human with no manager)
  const rootPerson = people.find((p) => !p.reportsTo) || people[0] || null;
  if (rootPerson) {
    path.push({ id: rootPerson.id, kind: "person", name: rootPerson.name });
    return { path, ownerId: rootPerson.id, ownerName: rootPerson.name };
  }
  return { path, ownerId: null, ownerName: "Unassigned" };
}

/**
 * Classifies an MCP / workflow tool name into one of the 4 approval risk tiers.
 */
export function classifyToolRisk(toolName = "") {
  const name = String(toolName || "").toLowerCase();
  if (
    /refund|payout|charge|payment|billing|invoice_pay|stripe_refund/.test(name)
  ) {
    return "financial";
  }
  if (
    /send|email|merge|delete|remove|archive|deploy|publish|post_external|vault_proxy/.test(
      name,
    )
  ) {
    return "external";
  }
  if (/create|update|write|remember|save|edit|assign|label|move/.test(name)) {
    return "internal";
  }
  return "read";
}

/**
 * Unified Org Governance, 4-Tier Approval Policy, Scoped Grants, Needs You
 * Escalations, Brain Sync Sources & Public Page Shares.
 */
export class OrgGovernanceService {
  constructor({ db, broadcastEvent }) {
    this.db = db;
    this.broadcastEvent = broadcastEvent;
    this.decisionListeners = new Set();
  }

  onDecision(listener) {
    if (typeof listener === "function") this.decisionListeners.add(listener);
    return () => this.decisionListeners.delete(listener);
  }

  // ---------- 4-Tier Approval Policy ----------
  async getPolicy() {
    const rows = await this.db.queryAll(
      "SELECT tier, mode FROM approval_policy",
    );
    const policy = { ...DEFAULT_POLICY };
    for (const row of rows) {
      if (RISK_TIERS.includes(row.tier)) {
        policy[row.tier] = row.tier === "financial" ? "ask" : row.mode;
      }
    }
    // Hard invariant: financial actions are never auto-approved.
    policy.financial = "ask";
    return policy;
  }

  async setTierPolicy(tier, mode) {
    if (!RISK_TIERS.includes(tier)) {
      const err = new Error(`Unknown approval tier: ${tier}`);
      err.statusCode = 400;
      throw err;
    }
    if (tier === "financial") {
      const err = new Error(
        "Payments and financial actions are hard-locked to Always ask",
      );
      err.statusCode = 400;
      throw err;
    }
    const cleanMode = mode === "auto" ? "auto" : "ask";
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO approval_policy (tier, mode, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(tier) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at`,
      [tier, cleanMode, now],
    );
    const policy = await this.getPolicy();
    this.broadcastEvent?.("governance_updated", { policy });
    return policy;
  }

  // ---------- Active Scoped Grants ----------
  async listGrants() {
    const rows = await this.db.queryAll(
      `SELECT id, scope, tool_name, granted_by, runs, created_at
       FROM approval_scoped_grants
       WHERE revoked_at IS NULL
       ORDER BY created_at DESC`,
    );
    return rows.map((r) => ({
      id: r.id,
      scope: r.scope,
      toolName: r.tool_name,
      grantedBy: r.granted_by,
      runs: Number(r.runs || 0),
      createdAt: r.created_at,
    }));
  }

  async createGrant({ scope, toolName, grantedBy }) {
    if (classifyToolRisk(toolName) === "financial") {
      const err = new Error("Scoped bypasses are disabled for financial tools");
      err.statusCode = 400;
      throw err;
    }
    const id = `grant_${crypto.randomBytes(5).toString("hex")}`;
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO approval_scoped_grants (id, scope, tool_name, granted_by, runs, created_at, revoked_at)
       VALUES (?, ?, ?, ?, 1, ?, NULL)`,
      [
        id,
        String(scope || "#general").trim(),
        String(toolName || "hq.action").trim(),
        String(grantedBy || "Teammate").trim(),
        now,
      ],
    );
    const grants = await this.listGrants();
    this.broadcastEvent?.("governance_updated", { grants });
    return grants.find((g) => g.id === id);
  }

  async revokeGrant(grantId) {
    const now = new Date().toISOString();
    await this.db.exec(
      "UPDATE approval_scoped_grants SET revoked_at = ? WHERE id = ?",
      [now, String(grantId || "")],
    );
    const grants = await this.listGrants();
    this.broadcastEvent?.("governance_updated", { grants });
    return grants;
  }

  async hasActiveGrant(scope, toolName) {
    if (classifyToolRisk(toolName) === "financial") return false;
    const row = await this.db.queryOne(
      `SELECT id FROM approval_scoped_grants
       WHERE revoked_at IS NULL AND scope = ? AND tool_name = ? LIMIT 1`,
      [String(scope || ""), String(toolName || "")],
    );
    if (!row) return false;
    await this.db.exec(
      "UPDATE approval_scoped_grants SET runs = runs + 1 WHERE id = ?",
      [row.id],
    );
    return true;
  }

  // ---------- Unified Needs You Escalations (Routed Live via Org Chart) ----------
  async listNeedsYou(workspace) {
    const rows = await this.db.queryAll(
      `SELECT * FROM needs_you_items ORDER BY created_at DESC LIMIT 100`,
    );
    const pending = [];
    const handled = [];
    for (const r of rows) {
      const resolved = resolveEscalationPath(workspace, r.origin_agent_id);
      const item = {
        id: r.id,
        originAgentId: r.origin_agent_id,
        ownerId: resolved.ownerId,
        ownerName: resolved.ownerName,
        escalationPath: resolved.path,
        category: r.category,
        kind: r.kind,
        scope: r.scope,
        toolName: r.tool_name,
        appName: r.app_name,
        title: r.title,
        meta: r.meta,
        financial: Boolean(r.financial),
        status: r.status,
        decidedBy: r.decided_by || null,
        createdAt: r.created_at,
        decidedAt: r.decided_at || null,
      };
      if (r.status === "pending") pending.push(item);
      else handled.push(item);
    }
    return { pending, handled: handled.slice(0, 30) };
  }

  /** Who has to decide something and whether it is about money. Null when unknown. */
  async findNeedsYou(id, workspace) {
    const row = await this.db.queryOne(
      "SELECT origin_agent_id, financial FROM needs_you_items WHERE id = ?",
      [String(id || "")],
    );
    if (!row) return null;
    const { ownerId } = resolveEscalationPath(workspace, row.origin_agent_id);
    return { ownerId, financial: Boolean(row.financial) };
  }

  async createEscalation(input, workspace) {
    const id = `ny_${crypto.randomBytes(5).toString("hex")}`;
    const now = new Date().toISOString();
    const originAgentId = String(input.originAgentId || "coo")
      .replace(/^@/, "")
      .trim();
    const toolName = String(input.toolName || "hq.outbound").trim();
    const financial =
      Boolean(input.financial) || classifyToolRisk(toolName) === "financial";
    const scope = String(input.scope || "#general").trim();

    // If a non-financial scoped grant already covers this room + tool, resolve immediately!
    const autoTrusted =
      !financial && (await this.hasActiveGrant(scope, toolName));

    await this.db.exec(
      `INSERT INTO needs_you_items
       (id, origin_agent_id, category, kind, scope, tool_name, app_name, title, meta, financial, status, decided_by, created_at, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        originAgentId,
        String(input.category || (financial ? "financial" : "external")),
        String(input.kind || (financial ? "Payment" : "Approval gate")),
        scope,
        toolName,
        String(input.appName || "Bolster HQ"),
        String(input.title || "Approval needed").trim(),
        String(input.meta || "").trim(),
        financial ? 1 : 0,
        autoTrusted ? "approved" : "pending",
        autoTrusted ? "Scoped grant" : null,
        now,
        autoTrusted ? now : null,
      ],
    );

    const resolved = resolveEscalationPath(workspace, originAgentId);
    const created = {
      id,
      originAgentId,
      ownerId: resolved.ownerId,
      ownerName: resolved.ownerName,
      escalationPath: resolved.path,
      category: String(
        input.category || (financial ? "financial" : "external"),
      ),
      kind: String(input.kind || (financial ? "Payment" : "Approval gate")),
      scope,
      toolName,
      appName: String(input.appName || "Bolster HQ"),
      title: String(input.title || "Approval needed").trim(),
      meta: String(input.meta || "").trim(),
      financial,
      status: autoTrusted ? "approved" : "pending",
      createdAt: now,
    };
    this.broadcastEvent?.("needs_you_updated", { item: created });
    return created;
  }

  async decideEscalation({
    id,
    decision = "approve",
    trustScope = false,
    actorId,
    actorName,
    workspace,
  }) {
    const row = await this.db.queryOne(
      "SELECT * FROM needs_you_items WHERE id = ?",
      [String(id || "")],
    );
    if (!row) {
      const err = new Error("Escalation item not found");
      err.statusCode = 404;
      throw err;
    }
    // Approving again would do again what was approved, such as paying someone.
    if (row.status !== "pending") {
      const err = new Error("This was already decided");
      err.statusCode = 409;
      throw err;
    }
    const status = decision === "deny" ? "denied" : "approved";
    const now = new Date().toISOString();
    await this.db.exec(
      "UPDATE needs_you_items SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?",
      [status, actorName || actorId || "Teammate", now, row.id],
    );

    let grant = null;
    if (status === "approved" && trustScope && !row.financial) {
      grant = await this.createGrant({
        scope: row.scope,
        toolName: row.tool_name,
        grantedBy: actorName || actorId || "Teammate",
      });
    }

    let execution = null;
    for (const listener of this.decisionListeners) {
      try {
        const res = await listener({
          id: row.id,
          status,
          toolName: row.tool_name,
          scope: row.scope,
          title: row.title,
          meta: row.meta,
          actorId,
          actorName,
        });
        if (res) execution = res;
      } catch {
        // Post-approval listener failures never break decision persistence
      }
    }

    const feed = await this.listNeedsYou(workspace);
    this.broadcastEvent?.("needs_you_updated", {
      id: row.id,
      status,
      execution,
    });
    return { ok: true, id: row.id, status, grant, execution, ...feed };
  }

  // ---------- Brain-Synced Apps & Website Crawler ----------
  async listBrainSync() {
    const appRows = await this.db.queryAll(
      "SELECT app_id, enabled, updated_at FROM brain_sync_apps",
    );
    const sites = await this.db.queryAll(
      "SELECT id, url, cadence, page_count, last_synced_at FROM brain_website_sources ORDER BY url ASC",
    );
    const enabledApps = appRows
      .filter((r) => Boolean(r.enabled))
      .map((r) => r.app_id);
    return {
      enabledApps,
      websites: sites.map((s) => ({
        id: s.id,
        url: s.url,
        cadence: s.cadence,
        pageCount: Number(s.page_count || 0),
        lastSyncedAt: s.last_synced_at || null,
      })),
    };
  }

  async setBrainSyncApp(appId, enabled, actorId) {
    const clean = String(appId || "").trim();
    if (!clean) throw new Error("appId is required");
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO brain_sync_apps (app_id, enabled, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(app_id) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [clean, enabled ? 1 : 0, actorId || "system", now],
    );
    const sync = await this.listBrainSync();
    this.broadcastEvent?.("governance_updated", { brainSync: sync });
    return sync;
  }

  async addWebsiteSource({ url, cadence = "6h" }) {
    const cleanUrl = String(url || "").trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      const err = new Error("Website URL must start with http:// or https://");
      err.statusCode = 400;
      throw err;
    }
    const id = `web_${crypto.randomBytes(4).toString("hex")}`;
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO brain_website_sources (id, url, cadence, page_count, last_synced_at)
       VALUES (?, ?, ?, 1, ?)`,
      [id, cleanUrl, String(cadence || "6h"), now],
    );
    return this.listBrainSync();
  }

  // ---------- Public Read-Only Page Shares ----------
  async getPublicShare(fileId) {
    const row = await this.db.queryOne(
      "SELECT * FROM public_page_shares WHERE file_id = ?",
      [String(fileId || "")],
    );
    if (!row)
      return { fileId, enabled: false, requireEmail: false, token: null };
    return {
      fileId: row.file_id,
      enabled: Boolean(row.enabled),
      requireEmail: Boolean(row.require_email),
      token: row.token,
      createdAt: row.created_at,
    };
  }

  async setPublicShare({ fileId, enabled, requireEmail = false, actorId }) {
    const existing = await this.db.queryOne(
      "SELECT token FROM public_page_shares WHERE file_id = ?",
      [String(fileId || "")],
    );
    const token =
      existing?.token || `pub_${crypto.randomBytes(9).toString("base64url")}`;
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO public_page_shares (token, file_id, enabled, require_email, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(file_id) DO UPDATE SET enabled = excluded.enabled, require_email = excluded.require_email`,
      [
        token,
        String(fileId),
        enabled ? 1 : 0,
        requireEmail ? 1 : 0,
        actorId || "system",
        now,
      ],
    );
    return this.getPublicShare(fileId);
  }

  async resolvePublicShare(token) {
    const row = await this.db.queryOne(
      "SELECT * FROM public_page_shares WHERE token = ? AND enabled = 1",
      [String(token || "")],
    );
    if (!row) return null;
    return {
      token: row.token,
      fileId: row.file_id,
      requireEmail: Boolean(row.require_email),
      createdAt: row.created_at,
    };
  }
}
