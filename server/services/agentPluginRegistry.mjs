import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canUserAccessAgent } from "../auth/auth.mjs";

function detectBinary(candidates) {
  for (const cand of candidates) {
    if (!cand) continue;
    if (cand.includes("/") && fs.existsSync(cand)) return cand;
    try {
      const resolved = execFileSync("which", [cand], {
        stdio: ["ignore", "pipe", "ignore"],
        encoding: "utf8",
      }).trim();
      if (resolved) return resolved;
    } catch {
      // Not on PATH
    }
  }
  return null;
}

/**
 * Maps a Bolster HQ agent's configured harness label to a Buzz 1.0 AgentPlugin ID.
 */
export function resolvePluginIdForHarness(harnessName = "") {
  const h = String(harnessName || "").toLowerCase();
  if (h.includes("claude")) return "claude-code";
  if (h.includes("codex")) return "codex";
  if (h.includes("direct") || h.includes("gateway")) return "direct-gateway";
  // Default bundled harness: lean goose-acp / oi-kit!
  return "goose-oi-kit";
}

/**
 * Buzz 1.0 Agent Plugin Architecture for Bolster HQ.
 *
 * Implements the 4 core primitives from oi-kit.org/showcase/buzz:
 *  1. Agent Plugin Registry (`goose-oi-kit` bundled default, `claude-code`, `codex`, `direct-gateway`)
 *  2. System Prompt Overrides + Live Mid-Turn Steering (teammates steer active runs in-flight)
 *  3. Progressive Tool Discovery via Bolster HQ's RBAC-scoped MCP Catalog (`BolsterMcpCatalog`)
 *  4. Tag-Based Session Lookup (`agent_session_tags`) for O(1) thread/channel/agent session resume
 */
export class AgentPluginRegistry {
  constructor({
    db,
    repoRoot,
    modelGateway,
    mcpCatalog,
    invokeAgentWithTools,
    broadcastEvent,
  }) {
    this.db = db;
    this.repoRoot = repoRoot || process.cwd();
    this.modelGateway = modelGateway;
    this.mcpCatalog = mcpCatalog;
    this.invokeAgentWithTools = invokeAgentWithTools;
    this.broadcastEvent = broadcastEvent;

    // Live in-flight turn registry for real-time mid-turn steering!
    // Map<sessionId, { emit, steeringQueue: Array<{ id, text, authorId, at }>, agentId, threadKey }>
    this.activeTurns = new Map();
  }

  listPlugins() {
    const gooseBin = detectBinary([
      process.env.GOOSE_BIN,
      path.join(
        this.repoRoot,
        "src-tauri/binaries/goosed-aarch64-apple-darwin",
      ),
      path.join(this.repoRoot, "src-tauri/binaries/goosed-x86_64-apple-darwin"),
      "goose-acp",
      "goose",
    ]);
    const claudeBin = detectBinary(["claude", "claude-code"]);
    const codexBin = detectBinary(["codex", "codex-acp"]);

    return [
      {
        id: "goose-oi-kit",
        name: "Goose / oi-kit (lean goose-acp)",
        transport: gooseBin ? "acp-bundled" : "oi-kit-inproc",
        bundled: true,
        isDefault: true,
        modelAgnostic: true,
        available: true,
        binaryPath: gooseBin,
        description:
          "Default bundled harness built on oi-kit. Model-agnostic across 60+ providers with minimal opinionated prompting.",
        capabilities: {
          systemPromptOverride: true,
          midTurnSteering: true,
          progressiveTools: true,
          tagLookup: true,
          mcpNative: true,
        },
      },
      {
        id: "claude-code",
        name: "Claude Code (Agent SDK)",
        transport: claudeBin ? "agent-sdk-cli" : "gateway-anthropic",
        bundled: false,
        isDefault: false,
        modelAgnostic: false,
        available: Boolean(claudeBin || process.env.ANTHROPIC_API_KEY),
        binaryPath: claudeBin,
        description:
          "External Claude Code plugin via Agent SDK; connects to Bolster HQ's /api/v1/mcp tool catalog.",
        capabilities: {
          systemPromptOverride: true,
          midTurnSteering: true,
          progressiveTools: true,
          tagLookup: true,
          mcpNative: true,
        },
      },
      {
        id: "codex",
        name: "Codex (app-server)",
        transport: codexBin ? "codex-app-server" : "gateway-openai",
        bundled: false,
        isDefault: false,
        modelAgnostic: false,
        available: Boolean(codexBin || process.env.OPENAI_API_KEY),
        binaryPath: codexBin,
        description:
          "External Codex plugin via app-server for sandboxed repo edits & audits; connects to /api/v1/mcp.",
        capabilities: {
          systemPromptOverride: true,
          midTurnSteering: true,
          progressiveTools: true,
          tagLookup: true,
          mcpNative: true,
        },
      },
      {
        id: "direct-gateway",
        name: "Bolster Cloud Model Gateway",
        transport: "http-sse",
        bundled: true,
        isDefault: false,
        modelAgnostic: true,
        available: true,
        binaryPath: null,
        description:
          "Zero-binary cloud/mobile fallback streaming directly through the Zero-Context Vault AI Gateway.",
        capabilities: {
          systemPromptOverride: true,
          midTurnSteering: true,
          progressiveTools: true,
          tagLookup: true,
          mcpNative: false,
        },
      },
    ];
  }

  /**
   * Buzz 1.0 Primitive #4: Fast Tag-Based Session Lookup (`agent_session_tags`).
   */
  async findSessionsByTags(tags = {}, userId = null, limit = 20) {
    const entries = Object.entries(tags).filter(
      ([k, v]) => k && v !== undefined && v !== null && String(v).trim() !== "",
    );

    let sessionIds = null;
    for (const [k, v] of entries) {
      const rows = await this.db.queryAll(
        "SELECT session_id FROM agent_session_tags WHERE tag_key = ? AND tag_value = ?",
        [String(k), String(v)],
      );
      const ids = new Set(rows.map((r) => r.session_id));
      if (sessionIds === null) {
        sessionIds = ids;
      } else {
        sessionIds = new Set([...sessionIds].filter((id) => ids.has(id)));
      }
      if (sessionIds.size === 0) return [];
    }

    let rows;
    if (sessionIds === null) {
      rows = userId
        ? await this.db.queryAll(
            "SELECT * FROM agent_plugin_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?",
            [userId, limit],
          )
        : await this.db.queryAll(
            "SELECT * FROM agent_plugin_sessions ORDER BY updated_at DESC LIMIT ?",
            [limit],
          );
    } else {
      const ids = Array.from(sessionIds);
      const placeholders = ids.map(() => "?").join(", ");
      const sql = userId
        ? `SELECT * FROM agent_plugin_sessions WHERE id IN (${placeholders}) AND user_id = ? ORDER BY updated_at DESC LIMIT ?`
        : `SELECT * FROM agent_plugin_sessions WHERE id IN (${placeholders}) ORDER BY updated_at DESC LIMIT ?`;
      rows = await this.db.queryAll(
        sql,
        userId ? [...ids, userId, limit] : [...ids, limit],
      );
    }

    const out = [];
    for (const r of rows) {
      const tagRows = await this.db.queryAll(
        "SELECT tag_key, tag_value FROM agent_session_tags WHERE session_id = ?",
        [r.id],
      );
      const tagMap = {};
      for (const tr of tagRows) tagMap[tr.tag_key] = tr.tag_value;
      out.push({
        id: r.id,
        pluginId: r.plugin_id,
        agentId: r.agent_id,
        userId: r.user_id,
        threadKey: r.thread_key,
        status: r.status,
        systemPromptOverride: r.system_prompt_override || "",
        steeringQueue: JSON.parse(r.steering_queue_json || "[]"),
        history: JSON.parse(r.history_json || "[]"),
        metadata: JSON.parse(r.metadata_json || "{}"),
        tags: tagMap,
        activeTurn: this.activeTurns.has(r.id),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      });
    }
    return out;
  }

  async _upsertSessionTags(sessionId, tags = {}) {
    const now = new Date().toISOString();
    for (const [k, v] of Object.entries(tags)) {
      if (!k || v === undefined || v === null || String(v).trim() === "")
        continue;
      await this.db.exec(
        `INSERT INTO agent_session_tags (session_id, tag_key, tag_value, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(session_id, tag_key) DO UPDATE SET tag_value = excluded.tag_value`,
        [sessionId, String(k), String(v), now],
      );
    }
  }

  async getOrCreateTaggedSession({
    pluginId,
    agentId,
    userId,
    threadKey,
    systemPromptOverride = "",
    tags = {},
  }) {
    const lookupTags = {
      ...(threadKey ? { threadKey } : {}),
      agentId,
      ...tags,
    };
    if (threadKey) {
      const existing = await this.findSessionsByTags(
        { threadKey, agentId },
        userId,
        1,
      );
      if (existing.length > 0) {
        await this._upsertSessionTags(existing[0].id, lookupTags);
        return existing[0];
      }
    }

    const sessionId = `aps_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO agent_plugin_sessions
       (id, plugin_id, agent_id, user_id, thread_key, status, system_prompt_override, steering_queue_json, history_json, metadata_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId,
        pluginId,
        agentId,
        userId,
        threadKey || null,
        "idle",
        systemPromptOverride || "",
        "[]",
        "[]",
        JSON.stringify({ createdVia: "agent-plugin-registry" }),
        now,
        now,
      ],
    );
    await this._upsertSessionTags(sessionId, lookupTags);
    const created = await this.findSessionsByTags(
      { threadKey, agentId },
      userId,
      1,
    );
    return (
      created.find((s) => s.id === sessionId) || {
        id: sessionId,
        pluginId,
        agentId,
        userId,
        threadKey: threadKey || null,
        status: "idle",
        systemPromptOverride,
        steeringQueue: [],
        history: [],
        metadata: {},
        tags: lookupTags,
      }
    );
  }

  /**
   * Buzz 1.0 Primitive #1: Live Mid-Turn Steering.
   * Injects a teammate's follow-up instruction into an active or persisted plugin session.
   */
  async steerSession({ sessionId, text, actorId = "system" }) {
    const cleanText = String(text || "").trim();
    if (!cleanText) {
      const err = new Error("Steering text is required");
      err.statusCode = 400;
      throw err;
    }

    const row = await this.db.queryOne(
      "SELECT * FROM agent_plugin_sessions WHERE id = ?",
      [sessionId],
    );
    if (!row) {
      const err = new Error(`Plugin session ${sessionId} not found`);
      err.statusCode = 404;
      throw err;
    }

    const now = new Date().toISOString();
    const steerEntry = {
      id: `str_${crypto.randomBytes(4).toString("hex")}`,
      text: cleanText,
      actorId,
      at: now,
    };

    const queue = JSON.parse(row.steering_queue_json || "[]");
    queue.push(steerEntry);

    await this.db.exec(
      "UPDATE agent_plugin_sessions SET steering_queue_json = ?, updated_at = ? WHERE id = ?",
      [JSON.stringify(queue), now, sessionId],
    );

    const active = this.activeTurns.get(sessionId);
    const liveInjected = Boolean(active);
    if (active) {
      active.steeringQueue.push(steerEntry);
      try {
        active.emit("steered", {
          sessionId,
          steer: steerEntry,
          liveInjected: true,
        });
      } catch {
        // Stream may have closed
      }
    }

    if (this.broadcastEvent) {
      this.broadcastEvent("agent_turn_steered", {
        sessionId,
        threadKey: row.thread_key,
        agentId: row.agent_id,
        steer: steerEntry,
        liveInjected,
      });
    }

    return {
      ok: true,
      sessionId,
      steer: steerEntry,
      liveInjected,
      queuedCount: queue.length,
    };
  }

  /**
   * Unified Buzz 1.0 Streaming Turn Dispatcher across plugins (`goose-oi-kit`, `claude-code`, `codex`, `direct-gateway`).
   */
  async runStreamingTurn({
    agentId,
    threadKey = "",
    prompt,
    userId = "system",
    pluginId: requestedPluginId = "",
    systemPromptOverride = "",
    tags = {},
    fullSnapshot = null,
    emit,
  }) {
    const cleanAgentId = String(agentId || "coder")
      .replace(/^@/, "")
      .trim();
    const snap = fullSnapshot || (await this.db.loadWorkspaceSnapshot());
    const agent = snap?.agents?.find(
      (a) => a.id === cleanAgentId || a.handle === `@${cleanAgentId}`,
    );

    if (
      agent &&
      snap &&
      userId &&
      userId !== "system" &&
      !canUserAccessAgent(agent, userId)
    ) {
      const err = new Error(`Forbidden: no access to agent ${agent.handle}`);
      err.statusCode = 403;
      throw err;
    }

    const pluginId =
      requestedPluginId || resolvePluginIdForHarness(agent?.harness);

    const session = await this.getOrCreateTaggedSession({
      pluginId,
      agentId: cleanAgentId,
      userId,
      threadKey,
      systemPromptOverride,
      tags: {
        ...(threadKey && !threadKey.startsWith("dm:")
          ? { channelId: threadKey }
          : {}),
        pluginId,
        ...tags,
      },
    });

    const now = new Date().toISOString();
    await this.db.exec(
      "UPDATE agent_plugin_sessions SET status = ?, plugin_id = ?, updated_at = ? WHERE id = ?",
      ["streaming", pluginId, now, session.id],
    );

    // Buzz 1.0 Primitive #3: Progressive Tool Discovery for this turn!
    const discoveredTools = this.mcpCatalog.discoverTools({
      query: prompt,
      limit: 4,
    });

    const turnState = {
      emit,
      steeringQueue: [...(session.steeringQueue || [])],
      agentId: cleanAgentId,
      threadKey,
    };
    this.activeTurns.set(session.id, turnState);

    emit("start", {
      sessionId: session.id,
      pluginId,
      agentId: cleanAgentId,
      tags: session.tags,
      discoveredTools: discoveredTools.map((t) => ({
        name: t.name,
        category: t.category,
      })),
    });

    emit("tools_discovered", {
      sessionId: session.id,
      progressiveDiscovery: true,
      loadedTools: discoveredTools.map((t) => ({
        name: t.name,
        category: t.category,
        description: t.description,
      })),
      totalCatalogSize: this.mcpCatalog.listAllTools().length,
    });

    try {
      const steeringNotes = turnState.steeringQueue
        .map((s) => `- [Mid-turn steer from ${s.actorId}]: ${s.text}`)
        .join("\n");

      const providerHint =
        pluginId === "claude-code"
          ? "anthropic"
          : pluginId === "codex"
            ? "openai"
            : undefined;

      const composedPrompt = [
        systemPromptOverride
          ? `[System Prompt Override]: ${systemPromptOverride}`
          : "",
        discoveredTools.length
          ? `[Progressively Discovered MCP Tools]: ${discoveredTools.map((t) => t.name).join(", ")}`
          : "",
        steeringNotes ? `[Active Steering Notes]:\n${steeringNotes}` : "",
        prompt,
      ]
        .filter(Boolean)
        .join("\n\n");

      const result = await this.invokeAgentWithTools({
        agentId: cleanAgentId,
        prompt: composedPrompt,
        userId,
        threadKey,
        fullSnapshot: snap,
        provider: providerHint,
        onDelta: (chunk) =>
          emit("delta", { text: chunk, sessionId: session.id }),
        onTool: (toolEvent) =>
          emit("tool", { ...toolEvent, sessionId: session.id }),
      });

      // Check if teammate injected a live mid-turn steer while the model was running!
      const liveSteers = turnState.steeringQueue.slice(
        (session.steeringQueue || []).length,
      );
      const steerSummary = liveSteers.length
        ? `\n\n[Applied ${liveSteers.length} mid-turn steer(s): ${liveSteers.map((s) => `"${s.text}"`).join("; ")}]`
        : "";

      const finalText = result.text ? `${result.text}${steerSummary}` : null;
      const doneAt = new Date().toISOString();
      const nextHistory = [
        ...(session.history || []).slice(-18),
        { role: "user", text: prompt, at: now },
        ...(liveSteers.map((s) => ({
          role: "steer",
          text: s.text,
          actorId: s.actorId,
          at: s.at,
        })) || []),
        {
          role: "assistant",
          text: finalText || "(local fallback)",
          pluginId,
          at: doneAt,
        },
      ];

      await this.db.exec(
        "UPDATE agent_plugin_sessions SET status = ?, steering_queue_json = ?, history_json = ?, updated_at = ? WHERE id = ?",
        ["idle", "[]", JSON.stringify(nextHistory), doneAt, session.id],
      );

      const finalPayload = {
        ...result,
        text: finalText,
        sessionId: session.id,
        pluginId,
        tags: session.tags,
        discoveredTools: discoveredTools.map((t) => t.name),
        appliedSteers: liveSteers,
      };
      emit("done", finalPayload);
      return finalPayload;
    } finally {
      this.activeTurns.delete(session.id);
    }
  }
}
