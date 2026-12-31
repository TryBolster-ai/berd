import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  canUserAccessAgent,
  canUserAccessChannel,
  getAuthorizedBrainRepoIdsForUser,
} from "../auth/auth.mjs";

const TOOL_CATALOG = [
  {
    name: "discover_tools",
    category: "core",
    alwaysLoaded: true,
    description:
      "Progressively discover Bolster HQ MCP tools matching a query or category without loading the entire catalog into context.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Keywords describing needed capability",
        },
        category: {
          type: "string",
          description:
            "Optional category: connections, workflows, brain, tasks, channels, brand, design, qa, subagents, vault",
        },
      },
    },
  },
  {
    name: "brain_search",
    category: "brain",
    alwaysLoaded: false,
    description:
      "Search authorized Federated Company Brain Git repositories (strictly scoped to the requesting user's RBAC).",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "brain_remember",
    category: "brain",
    alwaysLoaded: false,
    description:
      "Commit a structured markdown memory document to an authorized Company Brain Git repository.",
    inputSchema: {
      type: "object",
      required: ["relPath", "title", "content"],
      properties: {
        repoId: { type: "string" },
        relPath: { type: "string" },
        title: { type: "string" },
        content: { type: "string" },
      },
    },
  },
  {
    name: "list_tasks",
    category: "tasks",
    alwaysLoaded: false,
    description:
      "List two-way synced Bolster HQ tasks visible to the current user (filterable by channelId, assigneeId, or status).",
    inputSchema: {
      type: "object",
      properties: {
        channelId: { type: "string" },
        assigneeId: { type: "string" },
        status: { type: "string" },
      },
    },
  },
  {
    name: "create_task",
    category: "tasks",
    alwaysLoaded: false,
    description:
      "Create a live synced task assigned to a teammate or AI agent in a channel or My Day.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string" },
        channelId: { type: "string" },
        assigneeId: { type: "string" },
        due: { type: "string" },
      },
    },
  },
  {
    name: "list_channels",
    category: "channels",
    alwaysLoaded: false,
    description:
      "List public and private Bolster HQ channels the requesting user has access to.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "post_channel_message",
    category: "channels",
    alwaysLoaded: false,
    description: "Post a message into an authorized Bolster HQ channel.",
    inputSchema: {
      type: "object",
      required: ["channelId", "text"],
      properties: {
        channelId: { type: "string" },
        text: { type: "string" },
      },
    },
  },
  {
    name: "get_brand_tokens",
    category: "brand",
    alwaysLoaded: false,
    description:
      "Read canonical Bolster HQ Brand & Design System tokens (palette, typography, voice rules).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_design_frames",
    category: "design",
    alwaysLoaded: false,
    description:
      "List persistent Product UI and Marketing Ad Studio frames in the Dual-Mode Design Canvas.",
    inputSchema: {
      type: "object",
      properties: { mode: { type: "string", enum: ["product", "marketing"] } },
    },
  },
  {
    name: "run_browser_qa",
    category: "qa",
    alwaysLoaded: false,
    description:
      "Run a live server-side HTTP/HTML/title/status QA audit against a staging or local URL.",
    inputSchema: {
      type: "object",
      required: ["targetUrl"],
      properties: {
        targetUrl: { type: "string" },
        channelId: { type: "string" },
      },
    },
  },
  {
    name: "spawn_subagent",
    category: "subagents",
    alwaysLoaded: false,
    description:
      "Spawn an RBAC-scoped oi-kit child sub-agent session with turn budgets and optional approval gates.",
    inputSchema: {
      type: "object",
      required: ["targetAgentId", "goal"],
      properties: {
        targetAgentId: { type: "string" },
        goal: { type: "string" },
        maxTurns: { type: "number" },
      },
    },
  },
  {
    name: "brain_read_memory",
    category: "brain",
    alwaysLoaded: false,
    description:
      "Read a specific Company Brain document with updated date and commit provenance (strictly RBAC-scoped).",
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: {
        path: { type: "string" },
      },
    },
  },
  {
    name: "brain_forget",
    category: "brain",
    alwaysLoaded: false,
    description:
      "Remove an obsolete memory document from an authorized Company Brain repository.",
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: {
        path: { type: "string" },
      },
    },
  },
  {
    name: "save_page",
    category: "brain",
    alwaysLoaded: false,
    description:
      "Save or publish a structured markdown page into the Company Brain and return its citation metadata.",
    inputSchema: {
      type: "object",
      required: ["title", "content"],
      properties: {
        title: { type: "string" },
        content: { type: "string" },
        folder: { type: "string" },
        repoId: { type: "string" },
      },
    },
  },
  {
    name: "list_skills",
    category: "brain",
    alwaysLoaded: false,
    description:
      "List available SKILL.md playbooks in the workspace so external tools (Claude Code, Cursor, Codex) share the same instructions.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_skill",
    category: "brain",
    alwaysLoaded: false,
    description: "Read the full SKILL.md content of a named workspace skill.",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
      },
    },
  },
  {
    name: "browser_attach",
    category: "qa",
    alwaysLoaded: false,
    description:
      "Attach a central or agent co-browsing lease to an HQ shared PageView so teammates can watch or click Take over.",
    inputSchema: {
      type: "object",
      required: ["pageId"],
      properties: {
        pageId: { type: "string" },
        url: { type: "string" },
        step: { type: "string" },
        source: { type: "string", enum: ["central", "agent"] },
      },
    },
  },
  {
    name: "list_vault_handles",
    category: "vault",
    alwaysLoaded: false,
    description:
      "List metadata handles in the Zero-Context Credential Vault (never exposes raw secrets).",
    inputSchema: { type: "object", properties: {} },
  },
];

/**
 * RBAC-Scoped Bolster HQ MCP Tool Catalog + Progressive Tool Discovery.
 *
 * Implements Buzz 1.0's progressive tool discovery pattern:
 * - Default MCP `tools/list` returns the lightweight `discover_tools` entry + compact index
 *   (or full catalog when `progressive=false`), preventing large tool catalogs from bloating context.
 * - Every `tools/call` enforces the requesting human user's hard server-side RBAC boundary.
 */
export class BolsterMcpCatalog {
  constructor({
    db,
    vault,
    searchBrain,
    rememberToBrain,
    brandService,
    designCanvas,
    browserQa,
    browserBroker,
    oiKitRuntime,
    broadcastEvent,
    skillsDirs = [],
    extraTools = [],
  }) {
    // Tools owned by other parts of the server. Each brings its own `run`.
    this.extraTools = new Map(extraTools.map((t) => [t.name, t]));
    this.db = db;
    this.vault = vault;
    this.searchBrain = searchBrain;
    this.rememberToBrain = rememberToBrain;
    this.brandService = brandService;
    this.designCanvas = designCanvas;
    this.browserQa = browserQa;
    this.browserBroker = browserBroker || null;
    this.oiKitRuntime = oiKitRuntime;
    this.broadcastEvent = broadcastEvent;
    this.skillsDirs = skillsDirs;
  }

  discoverTools({ query = "", category = "", limit = 6 } = {}) {
    const cleanCategory = String(category || "")
      .trim()
      .toLowerCase();
    const terms = String(query || "")
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length > 1);

    let candidates =
      cleanCategory || terms.length > 0
        ? this.listAllTools().filter((t) => t.name !== "discover_tools")
        : this.listAllTools().filter((t) => !t.alwaysLoaded);
    if (cleanCategory) {
      candidates = candidates.filter((t) => t.category === cleanCategory);
    }

    if (terms.length === 0) {
      return candidates.slice(0, limit);
    }

    const scored = candidates
      .map((tool) => {
        const hay =
          `${tool.name} ${tool.category} ${tool.description}`.toLowerCase();
        let score = 0;
        for (const term of terms) {
          if (tool.name.toLowerCase().includes(term)) score += 3;
          if (tool.category.includes(term)) score += 2;
          if (hay.includes(term)) score += 1;
        }
        return { tool, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.tool);

    return scored.length > 0 ? scored : candidates.slice(0, Math.min(3, limit));
  }

  listAllTools() {
    const extra = [...this.extraTools.values()].map(
      ({ run: _run, ...tool }) => tool,
    );
    return [...TOOL_CATALOG, ...extra];
  }

  async callTool(name, args = {}, context = {}) {
    const userId = context.userId || "system";
    const actorLabel = context.actorLabel || `@${context.agentId || "agent"}`;
    const snap =
      context.fullSnapshot || (await this.db.loadWorkspaceSnapshot());

    const extra = this.extraTools.get(name);
    if (extra) return extra.run(args, userId);

    if (name === "discover_tools") {
      const matched = this.discoverTools({
        query: args.query,
        category: args.category,
        limit: Number(args.limit || 6),
      });
      return {
        tools: matched,
        totalCatalogSize: this.listAllTools().length,
        categories: Array.from(
          new Set(this.listAllTools().map((t) => t.category)),
        ),
      };
    }

    if (name === "brain_search") {
      const allowedRepoIds =
        snap && userId && userId !== "system"
          ? getAuthorizedBrainRepoIdsForUser(snap, userId)
          : ["repo-brain-pub"];
      const hits = this.searchBrain({
        query: String(args.query || ""),
        allowedRepoIds,
        limit: Number(args.limit || 5),
      });
      const docs = snap?.brainDocs || [];
      const citations = hits.map((h) => {
        const doc = docs.find((d) => d.path === h.path);
        return {
          path: h.path,
          title: doc?.title || h.path,
          updated: doc?.updated || "Recently synced",
          repoId: h.repoId || doc?.repoId || "repo-brain-pub",
        };
      });
      return { hits, citations, enforcedRepoIds: allowedRepoIds };
    }

    if (name === "brain_read_memory") {
      const allowedRepoIds =
        snap && userId && userId !== "system"
          ? getAuthorizedBrainRepoIdsForUser(snap, userId)
          : ["repo-brain-pub"];
      const doc = (snap?.brainDocs || []).find(
        (d) => d.path === String(args.path || ""),
      );
      if (!doc || !allowedRepoIds.includes(doc.repoId)) {
        const err = new Error("Memory document not found or forbidden");
        err.statusCode = 404;
        throw err;
      }
      return {
        path: doc.path,
        title: doc.title,
        updated: doc.updated,
        repoId: doc.repoId,
        summary: doc.summary,
        decisions: doc.decisions || [],
        actions: doc.actions || [],
        gitCommit: doc.gitCommit || "local",
      };
    }

    if (name === "brain_forget") {
      const allowedRepoIds =
        snap && userId && userId !== "system"
          ? getAuthorizedBrainRepoIdsForUser(snap, userId)
          : ["repo-brain-pub"];
      const targetPath = String(args.path || "");
      const doc = (snap?.brainDocs || []).find((d) => d.path === targetPath);
      if (!doc || !allowedRepoIds.includes(doc.repoId)) {
        const err = new Error("Memory document not found or forbidden");
        err.statusCode = 404;
        throw err;
      }
      await this.db.exec("DELETE FROM brain_docs WHERE path = ?", [targetPath]);
      this.broadcastEvent?.("workspace_refresh", {});
      return { ok: true, forgotten: targetPath };
    }

    if (name === "save_page") {
      const allowedRepoIds =
        snap && userId && userId !== "system"
          ? getAuthorizedBrainRepoIdsForUser(snap, userId)
          : ["repo-brain-pub"];
      const repoId = args.repoId || allowedRepoIds[0] || "repo-brain-pub";
      if (!allowedRepoIds.includes(repoId)) {
        const err = new Error(`Forbidden: no write access to ${repoId}`);
        err.statusCode = 403;
        throw err;
      }
      const slug = String(args.title || "page")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48);
      const folder = String(args.folder || "pages").replace(/^\/+|\/+$/g, "");
      const relPath = `${folder}/${slug || "page"}-${Date.now()}.md`;
      const committed = await this.rememberToBrain(
        {
          repoId,
          relPath,
          title: String(args.title || "Untitled page"),
          content: String(args.content || ""),
          author: actorLabel,
        },
        userId,
      );
      this.broadcastEvent?.("brain_committed", committed);
      return committed;
    }

    if (name === "list_skills" || name === "get_skill") {
      const found = [];
      for (const dir of this.skillsDirs) {
        if (!dir || !fs.existsSync(dir)) continue;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const skillFile = path.join(dir, entry.name, "SKILL.md");
          if (fs.existsSync(skillFile)) {
            const raw = fs.readFileSync(skillFile, "utf8");
            const descMatch = /description:\s*(.+)/i.exec(raw);
            found.push({
              name: entry.name,
              description: descMatch ? descMatch[1].trim() : "",
              content: raw,
            });
          }
        }
      }
      if (name === "list_skills") {
        return {
          skills: found.map(({ name: n, description }) => ({
            name: n,
            description,
          })),
        };
      }
      const skill = found.find(
        (s) => s.name.toLowerCase() === String(args.name || "").toLowerCase(),
      );
      if (!skill) {
        const err = new Error(`Skill "${args.name}" not found`);
        err.statusCode = 404;
        throw err;
      }
      return skill;
    }

    if (name === "browser_attach") {
      if (!this.browserBroker) {
        throw new Error("Browser session broker is not configured");
      }
      const session = this.browserBroker.attach({
        pageId: args.pageId,
        actorId: context.agentId || "central",
        actorLabel,
        source: args.source || "agent",
        url: args.url || "",
        step: args.step || "Inspecting page",
      });
      return { ok: true, session };
    }

    if (name === "brain_remember") {
      const allowedRepoIds =
        snap && userId && userId !== "system"
          ? getAuthorizedBrainRepoIdsForUser(snap, userId)
          : ["repo-brain-pub"];
      const repoId = args.repoId || allowedRepoIds[0] || "repo-brain-pub";
      if (!allowedRepoIds.includes(repoId)) {
        const err = new Error(
          `Forbidden: no write access to Brain repo ${repoId}`,
        );
        err.statusCode = 403;
        throw err;
      }
      const committed = await this.rememberToBrain(
        {
          repoId,
          relPath: String(args.relPath || `notes/${Date.now()}.md`),
          title: String(args.title || "Note"),
          content: String(args.content || ""),
          author: actorLabel,
        },
        userId,
      );
      if (this.broadcastEvent) {
        this.broadcastEvent("brain_committed", committed);
      }
      return committed;
    }

    if (name === "list_tasks") {
      const visibleChannelIds = new Set(
        (snap?.channels || [])
          .filter((c) => userId === "system" || canUserAccessChannel(c, userId))
          .map((c) => c.id),
      );
      let tasks = (snap?.tasks || []).filter(
        (t) => !t.channelId || visibleChannelIds.has(t.channelId),
      );
      if (args.channelId) {
        tasks = tasks.filter((t) => t.channelId === args.channelId);
      }
      if (args.assigneeId) {
        tasks = tasks.filter((t) => t.assigneeId === args.assigneeId);
      }
      if (args.status) {
        tasks = tasks.filter((t) => t.status === args.status);
      }
      return { tasks: tasks.slice(0, 40) };
    }

    if (name === "create_task") {
      if (args.channelId && snap && userId !== "system") {
        const ch = (snap.channels || []).find((c) => c.id === args.channelId);
        if (ch && !canUserAccessChannel(ch, userId)) {
          const err = new Error(`Forbidden: no access to channel #${ch.name}`);
          err.statusCode = 403;
          throw err;
        }
      }
      const task = {
        id: `Tsk-mcp-${crypto.randomBytes(2).toString("hex")}`,
        title: String(args.title || "Untitled task"),
        channelId: args.channelId || null,
        assigneeId: String(args.assigneeId || userId),
        due: String(args.due || "Today"),
        status: "todo",
        source: args.channelId ? "channel" : "notepad",
      };
      await this.db.upsertTask(task);
      if (this.broadcastEvent) {
        this.broadcastEvent("task_upserted", {
          task,
          db: await this.db.getStats(),
        });
      }
      return { ok: true, task };
    }

    if (name === "list_channels") {
      const channels = (snap?.channels || [])
        .filter((c) => userId === "system" || canUserAccessChannel(c, userId))
        .map((c) => ({
          id: c.id,
          name: c.name,
          desc: c.desc,
          private: c.private,
        }));
      return { channels };
    }

    if (name === "post_channel_message") {
      const channelId = String(args.channelId || "");
      const ch = (snap?.channels || []).find((c) => c.id === channelId);
      if (!ch) {
        const err = new Error(`Channel ${channelId} not found`);
        err.statusCode = 404;
        throw err;
      }
      if (userId !== "system" && !canUserAccessChannel(ch, userId)) {
        const err = new Error(`Forbidden: no access to #${ch.name}`);
        err.statusCode = 403;
        throw err;
      }
      const msg = {
        id: `msg-mcp-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
        author: actorLabel,
        badge: "MCP Tool",
        isAgent: true,
        time: new Date().toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        }),
        text: String(args.text || ""),
        reactions: [],
        replies: [],
        deliveryStatus: "sent",
      };
      await this.db.insertMessage(channelId, msg);
      if (this.broadcastEvent) {
        this.broadcastEvent("message_created", {
          threadKey: channelId,
          message: msg,
          db: await this.db.getStats(),
        });
      }
      return { ok: true, message: msg };
    }

    if (name === "get_brand_tokens") {
      return { tokens: await this.brandService.getTokens() };
    }

    if (name === "list_design_frames") {
      return { frames: await this.designCanvas.listFrames(args.mode) };
    }

    if (name === "run_browser_qa") {
      const run = await this.browserQa.runQaAudit({
        targetUrl: String(args.targetUrl || "http://localhost:1520/"),
        channelId: args.channelId || null,
        agentId: context.agentId || "security",
        postToChannel: false,
        actorId: userId,
      });
      return { run };
    }

    if (name === "spawn_subagent") {
      const targetId = String(args.targetAgentId || "").replace(/^@/, "");
      const targetAgent = (snap?.agents || []).find((a) => a.id === targetId);
      if (
        targetAgent &&
        userId !== "system" &&
        !canUserAccessAgent(targetAgent, userId)
      ) {
        const err = new Error(`Forbidden: no access to @${targetId}`);
        err.statusCode = 403;
        throw err;
      }
      const workflow = await this.oiKitRuntime.startWorkflow({
        agentId: targetId,
        goal: String(args.goal || ""),
        userId,
        maxTurns: Number(args.maxTurns || 4),
        requireApprovals: false,
        fullSnapshot: snap,
      });
      return { workflow };
    }

    if (name === "list_vault_handles") {
      const secrets = await this.vault.listSecrets();
      return {
        handles: secrets.map((s) => ({
          handle: s.handle,
          provider: s.provider,
          scope: s.scope,
          allowedDomains: s.allowedDomains,
        })),
      };
    }

    const err = new Error(`Unknown MCP tool: ${name}`);
    err.statusCode = 404;
    throw err;
  }

  /**
   * Standard MCP Streamable HTTP JSON-RPC 2.0 handler (`POST /api/v1/mcp`).
   */
  async handleJsonRpc(rpc, context = {}) {
    const id = rpc?.id ?? null;
    const method = String(rpc?.method || "");
    const params = rpc?.params || {};

    try {
      if (method === "initialize") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2025-03-26",
            serverInfo: {
              name: "bolster-hq-mcp",
              version: "1.0.0",
            },
            capabilities: {
              tools: { listChanged: false },
            },
          },
        };
      }

      if (method === "tools/list") {
        const progressive = params.progressive !== false;
        const rawTools = progressive
          ? [
              ...this.listAllTools().filter((t) => t.alwaysLoaded),
              ...this.discoverTools({
                query: params.query || "",
                category: params.category || "",
                limit: Number(params.limit || 4),
              }),
            ]
          : this.listAllTools();
        const seenNames = new Set();
        const tools = rawTools.filter((t) => {
          if (seenNames.has(t.name)) return false;
          seenNames.add(t.name);
          return true;
        });
        return {
          jsonrpc: "2.0",
          id,
          result: {
            tools: tools.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
            })),
            progressiveDiscovery: progressive,
            totalCatalogSize: this.listAllTools().length,
          },
        };
      }

      if (method === "tools/call") {
        const result = await this.callTool(
          String(params.name || ""),
          params.arguments || {},
          context,
        );
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          },
        };
      }

      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: err?.statusCode === 403 ? -32003 : -32000,
          message: err instanceof Error ? err.message : "MCP tool error",
        },
      };
    }
  }
}
