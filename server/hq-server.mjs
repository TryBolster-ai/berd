#!/usr/bin/env node
/**
 * Bolster HQ Multi-User Control Plane Server
 *
 * - Dual DB driver: PostgreSQL (`DATABASE_URL`) in production, SQLite 3 WAL locally
 * - Real server-side Bearer session auth + scrypt password hashing
 * - Hard server-side RBAC filtering (private channels, private agents, private Federated Brain repos)
 * - Granular row-level REST endpoints (concurrent multi-user safe)
 * - Permission-scoped real-time SSE fan-out (`GET /api/v1/events`)
 * - Isolated Federated Git Brain commits & search on disk
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAgents } from "./agents/index.mjs";
import { listAgentPlugins } from "./agents/plugins.mjs";
import { handleAgentRoute, handleOldAgentRoute } from "./agents/routes.mjs";
import {
  canUserAccessAgent,
  canUserAccessThread,
  extractBearerToken,
  filterWorkspaceForUser,
  getAuthorizedBrainRepoIdsForUser,
  hashPassword,
  isOpenThread,
  verifyPassword,
  canUserAccessChannel,
} from "./auth/auth.mjs";
import { createChatReview } from "./brains/chatReview.mjs";
import { createSavedPages } from "./brains/savedPages.mjs";
import { UnifiedDbAdapter } from "./db/adapter.mjs";
import { toJson } from "./jsonText.mjs";
import {
  acceptMessage,
  acceptPatch,
  acceptReply,
  deleteDroppedFiles,
  isAuthor,
  mayResend,
  react,
  reactionsSeenBy,
} from "./messages.mjs";
import { serveStatic } from "./staticFiles.mjs";
import { ArtifactService } from "./services/artifactService.mjs";
import {
  BlobStoreService,
  blobIdOf,
  fileHeaders,
} from "./services/blobStore.mjs";
import { BolsterMcpCatalog } from "./services/bolsterMcpCatalog.mjs";
import { BrandService } from "./services/brandService.mjs";
import { BrowserQaService } from "./services/browserQaService.mjs";
import { BrowserSessionBroker } from "./services/browserSessionBroker.mjs";
import { DesignCanvasService } from "./services/designCanvasService.mjs";
import { OrgGovernanceService } from "./services/orgGovernanceService.mjs";
import { askPage, donePage } from "./services/desktopSignIn.mjs";
import { createDesktopUpdater } from "./services/desktopUpdate.mjs";
import {
  ensureWorkspaceDefaults,
  GoogleSsoService,
} from "./services/googleSsoService.mjs";
import { IngestionService } from "./services/ingestionService.mjs";
import { ModelGatewayService } from "./services/modelGateway.mjs";
import { OiKitRuntimeService } from "./services/oiKitRuntime.mjs";
import { RoutineEngine } from "./services/routineEngine.mjs";
import { VaultService } from "./services/vaultService.mjs";
import { createApps } from "./apps/index.mjs";
import { handleAppRoute } from "./apps/routes.mjs";
import { aiApps } from "./models/apps.mjs";
import { ownApps } from "./services/apps.mjs";
import { createModelCatalog } from "./models/catalog.mjs";
import { handleCodingAiProxy } from "./models/codingProxy.mjs";
import { KEY_REFUSED, PROVIDERS, providerById } from "./models/providers.mjs";
import { handleModelRoute } from "./models/routes.mjs";
import { createMods } from "./mods/index.mjs";
import { handleModHook, handleModRoute } from "./mods/routes.mjs";
import { createFiles } from "./files/index.mjs";
import {
  createGuestCookieHeader,
  deriveGuestSecret,
  handlePublicShareRoute,
} from "./files/publicShare.mjs";
import { handleFileRoute } from "./files/routes.mjs";
import { keepIdle } from "./idleConnections.mjs";
import { createDatabases } from "./databases/index.mjs";
import { createMarketing } from "./marketing/index.mjs";
import { createSocial } from "./social/index.mjs";
import { createRequests } from "./requests/index.mjs";
import { createHqWorkspaceAgentTools } from "./services/hqAgentTools.mjs";
import { createOffice, officeSettings } from "./office.mjs";
import { packedJson } from "./packing.mjs";
import { createProducts } from "./products/index.mjs";
import { createReceiving } from "./receiving.mjs";
import { sendPieces } from "./sending.mjs";
import { isDatabaseTrouble } from "./db/errors.mjs";
import { may } from "./auth/permissions.mjs";
import { COLLECTIONS, loadCollection } from "./workspace/collections.mjs";
import { applyChange, forgetOldChanges } from "./workspace/changes.mjs";
import { splitAgentChats } from "./workspace/agentChats.mjs";
import { splitSharedConversations } from "./workspace/directMessages.mjs";
import { whoLostOrGained } from "./workspace/visibility.mjs";
import { createStuff } from "./stuff/index.mjs";
import { handleStuffRoute } from "./stuff/routes.mjs";
import { createWorkflows } from "./workflows/index.mjs";
import { handleWebhook, handleWorkflowRoute } from "./workflows/routes.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.BOLSTER_HQ_PORT || 4152);
const HOST = process.env.BOLSTER_HQ_HOST || "127.0.0.1";
const DATA_ROOT =
  process.env.BOLSTER_HQ_DATA_DIR ||
  path.resolve(__dirname, "..", ".bolster-hq-data");
const DB_PATH = path.join(DATA_ROOT, "bolster-hq.db");
const BRAINS_ROOT = path.join(DATA_ROOT, "brains");
const IS_PROD = process.env.NODE_ENV === "production";

const STATIC_DIR = process.env.BOLSTER_HQ_STATIC_DIR
  ? path.resolve(process.env.BOLSTER_HQ_STATIC_DIR)
  : path.resolve(__dirname, "..", "dist");

fs.mkdirSync(BRAINS_ROOT, { recursive: true });

const db = new UnifiedDbAdapter({
  databaseUrl: process.env.DATABASE_URL,
  sqlitePath: DB_PATH,
});

// Connected SSE subscribers: Set<{ res, userId }>
const sseClients = new Set();

/** Sends an event to everyone it is meant for. `data` can be a function of the
    user id, for what looks different to each person. */
function broadcastScopedEvent(event, data, isAllowedForUser) {
  const write = (value) =>
    `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
  const same = typeof data === "function" ? null : write(data);
  for (const sub of sseClients) {
    if (isAllowedForUser && !isAllowedForUser(sub.userId)) continue;
    const payload = same ?? write(data(sub.userId));
    try {
      sub.res.write(payload);
    } catch {
      sseClients.delete(sub);
    }
  }
}

/* Office networks and proxies close a connection that is quiet for long, some of them
   within a minute. Browsers ignore this line. */
const KEEP_OPEN_MS = 25_000;
const keepEventsOpen = () =>
  setInterval(() => {
    for (const { res } of sseClients) res.write(": still here\n\n");
  }, KEEP_OPEN_MS).unref();

/** Ends the live updates of a session, or of everything a person has open. They
    are only checked when they begin, so one left open would go on for good. */
function endEvents(isOver) {
  for (const sub of sseClients) {
    if (!isOver(sub)) continue;
    sseClients.delete(sub);
    sub.res.end();
  }
}

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Bolster-Extension-Token, Stripe-Signature",
  );
}

function sendJson(res, status, data) {
  // First, because this can fail. After the head is out no other answer can be given.
  const text = toJson(data);
  setCors(res);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(text);
}

/** Begins an answer that arrives bit by bit, one JSON value on each line. Returns what
    writes the next one. */
function startLines(res) {
  setCors(res);
  res.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store",
  });
  return (value) => res.write(`${JSON.stringify(value)}\n`);
}

/** Text that arrives bit by bit. The last line says whether it is complete. */
async function streamLines(res, work) {
  const write = startLines(res);
  try {
    await work((text) => write({ text }));
    write({ done: true });
  } catch (err) {
    if (!err.statusCode) console.error("[hq]", err.message);
    write({
      error: err.statusCode
        ? err.message
        : "The model could not be reached. Try again in a moment.",
    });
  }
  res.end();
}

/** Begins an answer of named events, as browsers read them by themselves. */
function startEvents(res) {
  setCors(res);
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  return (event, data) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/* No other site may show it inside its own page and have someone press a button
   they cannot see. */
function sendPage(res, html) {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    "Cache-Control": "no-store",
  });
  res.end(html);
}

const MAX_BODY = 16 * 1024 * 1024;

const receiving = createReceiving();

/** Gives what was sent to `work`, which has it for as long as it runs. */
async function withBytes(req, work) {
  const sent = receiving.from(req);
  try {
    return await work((limit) => sent.bytes(limit));
  } finally {
    sent.done();
  }
}

const readTextBody = (req) =>
  withBytes(req, async (bytes) => (await bytes(MAX_BODY)).toString("utf8"));

async function readJsonBody(req) {
  const raw = (await readTextBody(req)).trim();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw Object.assign(new Error("HQ could not read that"), {
      statusCode: 400,
    });
  }
}

function validateRepoId(repoId) {
  // Never tidied up: access was checked for the name exactly as given.
  const clean = String(repoId || "");
  if (!clean || clean.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(clean)) {
    throw new Error("Invalid brain repository id");
  }
  return clean;
}

function validateRelMdPath(relPath) {
  const clean = String(relPath || "")
    .trim()
    .replace(/^\/+/, "");
  if (!clean || clean.length > 240 || clean.includes("..")) {
    throw new Error("Invalid relative markdown path");
  }
  const normalized = path.posix.normalize(clean);
  if (normalized.startsWith("..") || path.isAbsolute(normalized)) {
    throw new Error("Path traversal is not allowed");
  }
  return normalized.endsWith(".md") ? normalized : `${normalized}.md`;
}

function runGit(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function ensureIsolatedBrainRepo(repoId) {
  const repoDir = path.join(BRAINS_ROOT, repoId);
  fs.mkdirSync(repoDir, { recursive: true });
  if (!fs.existsSync(path.join(repoDir, ".git"))) {
    try {
      runGit(repoDir, ["init", "-b", "main"]);
    } catch {
      runGit(repoDir, ["init"]);
    }
  }
  return repoDir;
}

function commitToBrain({
  repoId,
  relPath,
  title,
  content,
  author,
  commitMessage,
}) {
  const safeRepo = validateRepoId(repoId);
  const safeRel = validateRelMdPath(relPath);
  const repoDir = ensureIsolatedBrainRepo(safeRepo);
  const fullPath = path.join(repoDir, safeRel);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });

  const committedAt = new Date().toISOString();
  const safeTitle = String(title || "Untitled")
    .replace(/\n/g, " ")
    .trim();
  const safeAuthor = String(author || "Bolster HQ")
    .replace(/\n/g, " ")
    .trim();
  const md = [
    "---",
    `title: "${safeTitle.replace(/"/g, '\\"')}"`,
    `author: "${safeAuthor.replace(/"/g, '\\"')}"`,
    `repo: "${safeRepo}"`,
    `updated_at: "${committedAt}"`,
    "---",
    "",
    `# ${safeTitle}`,
    "",
    String(content || "").trim(),
    "",
  ].join("\n");

  fs.writeFileSync(fullPath, md, "utf8");

  let commitHash = "local";
  try {
    runGit(repoDir, ["add", "--", safeRel]);
    runGit(repoDir, [
      "-c",
      "user.name=Bolster HQ Brain",
      "-c",
      "user.email=brain@bolster.ai",
      "commit",
      "--allow-empty",
      "-m",
      commitMessage || `brain(${safeRepo}): update ${safeRel}`,
    ]);
    commitHash = runGit(repoDir, ["rev-parse", "--short", "HEAD"]);
  } catch {
    commitHash = "local";
  }

  return { repoId: safeRepo, relPath: safeRel, commitHash, committedAt };
}

/** Takes a document out of the brain. Its earlier versions stay in git. */
function removeFromBrain({ repoId, relPath }) {
  const safeRel = validateRelMdPath(relPath);
  const repoDir = ensureIsolatedBrainRepo(validateRepoId(repoId));
  if (!fs.existsSync(path.join(repoDir, safeRel))) return;
  fs.rmSync(path.join(repoDir, safeRel));
  try {
    runGit(repoDir, ["add", "-A", "--", safeRel]);
    runGit(repoDir, [
      "-c",
      "user.name=Bolster HQ Brain",
      "-c",
      "user.email=brain@bolster.ai",
      "commit",
      "-m",
      `brain(${repoId}): remove ${safeRel}`,
    ]);
  } catch (err) {
    console.error("[brain]", err.message);
  }
}

function walkMarkdown(baseDir, currentDir, out) {
  if (!fs.existsSync(currentDir)) return;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdown(baseDir, full, out);
    } else if (entry.name.toLowerCase().endsWith(".md")) {
      out.push(path.relative(baseDir, full).replace(/\\/g, "/"));
    }
  }
}

/** @param letters how much of each document comes back */
function searchBrain({ query, allowedRepoIds, limit = 15, letters = 180 }) {
  const terms = String(query || "")
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 1);
  if (!terms.length) return [];

  const hits = [];
  for (const rawId of allowedRepoIds || []) {
    let repoId;
    try {
      repoId = validateRepoId(rawId);
    } catch {
      continue;
    }
    const repoDir = path.join(BRAINS_ROOT, repoId);
    const files = [];
    walkMarkdown(repoDir, repoDir, files);
    for (const relPath of files) {
      const raw = fs.readFileSync(path.join(repoDir, relPath), "utf8");
      const lower = raw.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (relPath.toLowerCase().includes(term)) score += 4;
        score += lower.split(term).length - 1;
      }
      if (score > 0) {
        const heading = raw.match(/^#\s+(.+)$/m)?.[1]?.trim() || relPath;
        const snippet = raw
          .replace(/^---[\s\S]*?---\s*/, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, letters);
        hits.push({ repoId, relPath, title: heading, snippet, score });
      }
    }
  }
  hits.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath));
  return hits.slice(0, Math.min(25, Number(limit) || 15));
}

function listCommits(repoId, limit = 12) {
  const safeRepo = validateRepoId(repoId);
  const repoDir = path.join(BRAINS_ROOT, safeRepo);
  if (!fs.existsSync(path.join(repoDir, ".git"))) return [];
  try {
    const out = runGit(repoDir, [
      "log",
      "-n",
      String(Math.max(1, Math.min(50, Number(limit) || 12))),
      "--pretty=format:%h\t%an\t%cs\t%s",
    ]);
    return out
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [hash, author, date, message] = line.split("\t");
        return { hash, author, date, message };
      });
  } catch {
    return [];
  }
}

/**
 * Resolves the authenticated user for the incoming request.
 * - If a valid Bearer token is present, returns that authenticated session user.
 * - In local dev (non-production) without a token, falls back to the workspace's
 *   default owner so local preview works seamlessly while still supporting full login.
 * - In production (`NODE_ENV=production`), unauthenticated protected requests receive 401.
 */

async function resolveRequestUser(adapter, req, url, snapshot, requireAuth) {
  const token = extractBearerToken(req, url);
  if (token) {
    const session = await adapter.getAuthSession(token);
    if (session) {
      return { userId: session.userId, authenticated: true, token };
    }
    return { userId: null, authenticated: false, token: null };
  }
  if (!requireAuth && snapshot) {
    const fallbackUser =
      snapshot.currentUserId || snapshot.people?.[0]?.id || null;
    return { userId: fallbackUser, authenticated: false, token: null };
  }
  return { userId: null, authenticated: false, token: null };
}

export function createHqServer(adapter = db, options = {}) {
  const dataRoot = options.dataRoot || DATA_ROOT;
  const requireAuth = options.requireAuth ?? IS_PROD;
  /* For services that post on their own. Messages and tasks go only to people who
     can open the channel, and only events that are fine for everyone pass besides
     those. No page listens for the rest, and several carried private goals, file
     names and answers to every signed-in person.

     Of what waits for somebody and of the rules about it, pages are only told that it
     changed, and read again what they may see. Both used to be left out here, so what an
     agent or a colleague asked for came up only after a reload. */
  const FOR_EVERYONE = [
    "user_upserted",
    "brand_updated",
    "browser_session_updated",
  ];
  const ONLY_THAT = ["needs_you_updated", "governance_updated"];
  const announce = async (event, data) => {
    const channelId =
      event === "message_created"
        ? data.threadKey
        : event === "task_upserted"
          ? data.task.channelId
          : null;
    if (!channelId) {
      if (event === "task_upserted" || FOR_EVERYONE.includes(event))
        broadcastScopedEvent(event, data);
      else if (ONLY_THAT.includes(event)) broadcastScopedEvent(event, {});
      return;
    }
    const channel = await adapter.getChannel(channelId);
    broadcastScopedEvent(event, data, (uid) =>
      canUserAccessChannel(channel, uid),
    );
  };
  const vault = new VaultService(adapter, dataRoot, {
    allowLoopback: !requireAuth,
  });
  const blobStore = new BlobStoreService(adapter, vault, dataRoot);
  const modelCatalog = createModelCatalog({
    db: adapter,
    vault,
    broadcast: broadcastScopedEvent,
  });
  const modelGateway = new ModelGatewayService(adapter, modelCatalog);

  const files = createFiles({
    db: adapter,
    blobs: blobStore,
    broadcast: broadcastScopedEvent,
    git: { commit: commitToBrain, remove: removeFromBrain },
    complete: (request) =>
      modelGateway.complete({ effort: "medium", ...request }),
    personaOf: async (agentId, userId) => {
      if (!agentId) return null;
      const agents = await loadCollection(adapter, COLLECTIONS.agents);
      const agent = agents.find((a) => a.id === agentId);
      if (!agent || !canUserAccessAgent(agent, userId)) {
        const err = new Error("You cannot ask that agent");
        err.statusCode = 403;
        throw err;
      }
      return `You are ${agent.name} (${agent.handle}). Your focus: ${agent.task}`;
    },
    // Without sign-in HQ is one person's own.
    admins: async (tx = adapter) => {
      if (!requireAuth) return () => true;
      const people = await loadCollection(tx, COLLECTIONS.people);
      const ids = new Set(
        people.filter((p) => may(p, "admin")).map((p) => p.id),
      );
      return (userId) => ids.has(userId);
    },
  });

  /** Writes a document to the brain. Its page follows a moment later, as `page`. */
  const writeToBrain = (input) => {
    const saved = commitToBrain(input);
    const page = files.brain.written({
      ...saved,
      ...input,
      relPath: saved.relPath,
    });
    return { saved, page };
  };

  /**
   * Whatever is remembered is also a page that people can read and edit.
   *
   * @param userId who writes it, or who an agent writes it for. They have to be allowed
   *   to change that page. HQ itself, in its routines, asks nobody.
   */
  const rememberToBrain = async (input, userId = null) => {
    if (userId && userId !== "system")
      await files.brain.mayWrite(
        userId,
        input.repoId,
        validateRelMdPath(input.relPath),
      );
    const { saved, page } = writeToBrain(input);
    void page.catch((err) => console.error("[files] brain", err.message));
    return saved;
  };

  /** Puts something in a conversation that no person wrote, and shows it to everyone
      who can read it there. `reply` goes in the thread of the message `msgId`. */
  const postIn = async (threadKey, { message, msgId, reply }) => {
    if (reply) await adapter.addReply(msgId, reply);
    else await adapter.insertMessage(threadKey, message);
    const workspace = await adapter.loadWorkspaceSnapshot();
    const mayRead = (uid) => canUserAccessThread(workspace, threadKey, uid);
    if (reply)
      broadcastScopedEvent(
        "reply_created",
        { threadKey, msgId, reply },
        mayRead,
      );
    else
      broadcastScopedEvent("message_created", { threadKey, message }, mayRead);
  };

  const savedPages = createSavedPages({
    files,
    write: writeToBrain,
    erase: removeFromBrain,
  });
  const chatReview = createChatReview({
    db: adapter,
    complete: (request) =>
      modelGateway.complete({ effort: "medium", ...request }),
    connected: async () => Boolean(await modelCatalog.choose({})),
    search: searchBrain,
    pages: savedPages,
    post: (threadKey, words) =>
      postIn(threadKey, {
        message: {
          time: new Date().toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          }),
          reactions: [],
          replies: [],
          deliveryStatus: "sent",
          ...words,
        },
      }),
  });

  const agents = createAgents({
    db: adapter,
    complete: (request) => modelGateway.complete(request),
    searchBrain,
    remember: rememberToBrain,
    files,
    blobs: blobStore,
    async post(threadKey, words) {
      await postIn(threadKey, words);
      // What starts with a message starts with that of an agent too.
      if (words.message) workflows.messagePosted(threadKey, words.message);
    },
    // Whoever asked sees the answer being written instead.
    async typing({ threadKey, agent, userId, is }) {
      const workspace = await adapter.loadWorkspaceSnapshot();
      broadcastScopedEvent(
        "typing_indicator",
        {
          threadKey,
          userId: agent.id,
          userName: agent.handle,
          isTyping: is,
        },
        (uid) =>
          uid !== userId && canUserAccessThread(workspace, threadKey, uid),
      );
    },
  });

  const brainCommitAdapter = async ({
    repoId,
    relativePath,
    content,
    commitMessage,
    author,
    title,
  }) => {
    const out = await rememberToBrain({
      repoId: repoId || "repo-brain-pub",
      relPath: relativePath,
      title: title || path.basename(relativePath, ".md"),
      content,
      author: author || "bolster-hq",
      commitMessage,
    });
    return { ...out, commit: out.commitHash };
  };

  const routineEngine = new RoutineEngine({
    db: adapter,
    modelGateway,
    brainCommit: brainCommitAdapter,
    broadcastEvent: announce,
  });

  const ingestion = new IngestionService({
    db: adapter,
    vault,
    blobStore,
    brainCommit: brainCommitAdapter,
    broadcastEvent: announce,
    dataRoot,
  });

  const artifactService = new ArtifactService({
    db: adapter,
    dataRoot,
    broadcastEvent: announce,
  });

  const browserQa = new BrowserQaService({
    db: adapter,
    blobStore,
    broadcastEvent: announce,
  });

  const designCanvas = new DesignCanvasService({
    db: adapter,
    brainCommit: brainCommitAdapter,
    broadcastEvent: announce,
  });

  const brandService = new BrandService({
    db: adapter,
    brainCommit: brainCommitAdapter,
    broadcastEvent: announce,
  });

  const googleSso = new GoogleSsoService({
    db: adapter,
    vault,
    broadcastEvent: announce,
    fetchImpl: options.fetchImpl,
  });

  const oiKitRuntime = new OiKitRuntimeService({
    db: adapter,
    modelGateway,
    searchBrain,
    rememberToBrain,
    brandService,
    browserQa,
    broadcastEvent: announce,
  });

  const workflows = createWorkflows({
    db: adapter,
    vault,
    broadcast: broadcastScopedEvent,
    // Without a place, so that the agent uses only what everyone may read. The steps
    // after it can send the answer to any channel, list or other service.
    askAgent: async ({ agentId, prompt, userId }) =>
      agents.invoke({
        agentId,
        prompt,
        userId,
        fullSnapshot: await adapter.loadWorkspaceSnapshot(),
      }),
    appsChanged: () => apps.changed(),
    received: (event) => marketing.received(event),
  });
  const desktopUpdater = createDesktopUpdater({
    connections: workflows.connections,
  });

  /** Whether someone has a permission. Without sign-in HQ is one person's own. */
  const mayDo = async (userId, permission) => {
    if (!requireAuth) return true;
    const people = await loadCollection(adapter, COLLECTIONS.people);
    return may(
      people.find((p) => p.id === userId),
      permission,
    );
  };
  const mods = createMods({
    may: mayDo,
    db: adapter,
    broadcast: broadcastScopedEvent,
    complete: (request) =>
      modelGateway.complete({
        effort: "high",
        ...request,
        agentId: "mod-writer",
      }),
    workflows: workflows.engine,
    lists: workflows.lists,
    files: files.forMods,
    vault,
    // Names and shapes only. Messages and items stay out of the model's prompt.
    workspaceFor: async (userId) => ({
      channels: (await adapter.loadWorkspaceSnapshot()).channels
        .filter((c) => canUserAccessChannel(c, userId))
        .map(({ id, name, desc }) => ({ id, name, desc })),
      lists: await workflows.lists.forUser(userId),
      workflows: (await workflows.engine.list(userId)).map(
        ({ id, name, channelId, definition }) => ({
          id,
          name,
          channelId,
          trigger: definition.trigger,
        }),
      ),
      connections: (await workflows.connections.list()).map(
        ({ id, connectorId, name }) => ({ id, connectorId, name }),
      ),
      workflowTools: workflows.registry.describe(),
    }),
  });

  const products = createProducts({
    db: adapter,
    may: mayDo,
    broadcast: broadcastScopedEvent,
    complete: (request) => modelGateway.complete(request),
    findModel: modelCatalog.find,
    aiConnected: async () => Boolean(await modelCatalog.choose({})),
    canSearch: async () => {
      const searcher = PROVIDERS.find((p) => p.searchesWeb);
      const account = await modelCatalog.account(searcher.id);
      return Boolean(account) && account.error !== KEY_REFUSED;
    },
    appsChanged: () => apps.changed(),
    connections: workflows.connections,
    // Everybody in HQ sees a product, so only pictures added to one can be in it. A
    // file from a private channel must not become readable by naming its id here.
    readPicture: async (id) => {
      const blob = await blobStore.getBlob(id);
      return blob?.meta.category === "product" &&
        blob.meta.mimeType.startsWith("image/")
        ? { mimeType: blob.meta.mimeType, base64: blob.data.toString("base64") }
        : null;
    },
  });

  // Stable HMAC secret for signed external-guest cookies (derived from vault key or fallback).
  const guestSecret = deriveGuestSecret(
    process.env.BOLSTER_HQ_VAULT_KEY ||
      process.env.HQ_VAULT_MASTER_KEY ||
      vault.masterKeyHex ||
      "bolster-hq-guest-share-secret",
  );

  const apps = createApps({
    apps: [
      ...workflows.apps,
      ...aiApps({ vault, catalog: modelCatalog }),
      ...products.apps,
      ...ownApps({ googleSso, blobStore }),
    ],
    may: mayDo,
    broadcast: broadcastScopedEvent,
  });
  /** What HQ is connected to works for the whole company, so an admin decides. The
      vault and the file storage are the same decision in another place: any signed-in
      person could put in an AI key there, or have files sent to a server of their own. */
  const mustBeAdmin = async (userId, what) => {
    if (await mayDo(userId, "admin")) return;
    const refusal = new Error(`Only an admin can ${what}`);
    refusal.statusCode = 403;
    throw refusal;
  };

  /** Whether an id is among the things that `list` gives. */
  const among = (list) => async (userId) => {
    const ids = new Set((await list(userId)).map((it) => it.id));
    return (id) => ids.has(id);
  };
  const databases = createDatabases({
    adapter,
    vault,
    readBody: (r) => readJsonBody(r),
  });
  void databases.ensureSchema().catch((err) => {
    console.error("[databases] schema init failed:", err);
  });

  const requests = createRequests({
    db: adapter,
    broadcast: broadcastScopedEvent,
  });
  void requests.ensureSchema().catch((err) => {
    console.error("[requests] schema init failed:", err);
  });

  const stuff = createStuff({
    db: adapter,
    may: mayDo,
    broadcast: broadcastScopedEvent,
    seenBy: {
      channels: among(async (userId) =>
        (await loadCollection(adapter, COLLECTIONS.channels)).filter((c) =>
          canUserAccessChannel(c, userId),
        ),
      ),
      lists: among(workflows.lists.forUser),
      databases: among((userId) => databases.store.listFor(userId)),
      files: files.lookup.seenBy,
      // By page, "mod/page". A draft is only for whoever writes it.
      mods: async (userId) => {
        const isMod = await among(mods.list)(userId);
        return (page) => isMod(page.split("/")[0]);
      },
    },
    filePlace: files.lookup.placeOf,
    filesShownTo: files.lookup.shownTo,
  });

  const orgGovernance = new OrgGovernanceService({
    db: adapter,
    broadcastEvent: announce,
  });
  const marketing = createMarketing({
    adapter,
    connections: workflows.connections,
    may: mayDo,
    complete: (request) => modelGateway.complete(request),
    blobs: blobStore,
    withBytes,
    readBody: (r) => readJsonBody(r),
    orgGovernance,
    broadcast: broadcastScopedEvent,
  });
  void marketing.ensureSchema().catch((err) => {
    console.error("[marketing] schema init failed:", err);
  });
  const social = createSocial({
    adapter,
    readBody: (r) => readJsonBody(r),
    orgGovernance,
    broadcast: broadcastScopedEvent,
  });
  void social.ensureSchema().catch((err) => {
    console.error("[social] schema init failed:", err);
  });
  const browserBroker = new BrowserSessionBroker({
    broadcastEvent: announce,
  });

  const mcpCatalog = new BolsterMcpCatalog({
    extraTools: [
      ...workflows.agentTools,
      ...mods.agentTools,
      ...files.agentTools,
      ...products.agentTools,
      ...databases.agentTools,
      ...marketing.agentTools,
      ...social.agentTools,
      ...createHqWorkspaceAgentTools({ adapter, stuff }),
    ],
    db: adapter,
    vault,
    searchBrain,
    rememberToBrain,
    brandService,
    designCanvas,
    browserQa,
    browserBroker,
    oiKitRuntime,
    skillsDirs: [
      path.resolve(__dirname, "..", ".agents", "skills"),
      path.resolve(__dirname, "..", "distro", "skills"),
    ],
    broadcastEvent: announce,
  });

  if (!options.disableScheduler) {
    routineEngine.start();
    modelCatalog.start();
    chatReview.start();
    marketing.scheduler.start();
    void files.start().catch((err) => console.error("[files]", err.message));
    void Promise.all([workflows.start(), mods.start()]).catch((err) =>
      console.error("[workflows]", err.message),
    );
    void products
      .start()
      .catch((err) => console.error("[products]", err.message));
    /* The server this one replaces goes on for a few minutes, and stores direct
       messages and chats with agents in a way that nobody could read here. */
    const collectLate = async () => {
      const moved = [
        await splitSharedConversations(adapter),
        await splitAgentChats(adapter),
      ];
      if (moved.includes(true)) broadcastScopedEvent("workspace_refresh", {});
    };
    for (const minutes of [2, 5, 15])
      setTimeout(
        () => void collectLate().catch(() => {}),
        minutes * 60_000,
      ).unref();
    const sweepTimer = setInterval(() => {
      void collectLate().catch(() => {});
      void blobStore.sweepExpiredBlobs().catch(() => {});
      void forgetOldChanges(adapter).catch(() => {});
    }, 3_600_000);
    sweepTimer.unref?.();
  }

  const server = http.createServer(async (req, res) => {
    if (options.office?.answer(req, res)) return;
    setCors(res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // Null for what is no address, such as "//". That used to throw where nothing
    // caught it, and anyone could stop all of HQ with one request.
    const url = URL.parse(req.url || "/", `http://${HOST}:${PORT}`);
    if (!url) return sendJson(res, 400, { error: "Bad request" });
    const pathname = url.pathname;

    try {
      // ---------- Single-Origin Static Web SPA Serving ----------
      if (
        !pathname.startsWith("/api/") &&
        serveStatic(req, res, pathname, options.staticDir ?? STATIC_DIR)
      ) {
        return;
      }

      // ---------- Public Health & Auth Endpoints ----------
      if (req.method === "GET" && pathname === "/api/v1/health") {
        return sendJson(res, 200, {
          ok: true,
          service: "bolster-hq-control-plane",
          rbacEnforced: true,
          timestamp: new Date().toISOString(),
        });
      }

      // ---------- Public Native Desktop OTA Updater Endpoints ----------
      if (
        req.method === "GET" &&
        pathname.startsWith("/api/v1/desktop-update/download/")
      ) {
        const assetName = decodeURIComponent(
          pathname.slice("/api/v1/desktop-update/download/".length),
        );
        const result = await desktopUpdater.getDownloadRedirect(assetName);
        if (result.status === 302 && result.location) {
          res.writeHead(302, {
            Location: result.location,
            "Cache-Control": "no-store",
          });
          res.end();
          return;
        }
        return sendJson(res, result.status, {
          error:
            result.status === 404
              ? "Desktop update asset not found"
              : "Desktop update unavailable",
        });
      }

      const desktopUpdateMatch =
        req.method === "GET" &&
        pathname.match(
          /^\/api\/v1\/desktop-update\/([^/]+)\/([^/]+)\/([^/]+)$/,
        );
      if (desktopUpdateMatch) {
        const [, target, arch, currentVersion] = desktopUpdateMatch.map((s) =>
          decodeURIComponent(s),
        );
        const proto =
          String(req.headers["x-forwarded-proto"] || "")
            .split(",")[0]
            .trim() || "https";
        const host =
          String(req.headers["x-forwarded-host"] || req.headers.host || "")
            .split(",")[0]
            .trim() || "hq.bolsterbuilt.com";
        const result = await desktopUpdater.getUpdateManifest({
          target,
          arch,
          currentVersion,
          origin: `${proto}://${host}`,
        });
        if (result.status === 204) {
          res.writeHead(204, { "Cache-Control": "no-store" });
          res.end();
          return;
        }
        return sendJson(res, result.status, result.body);
      }

      if (req.method === "POST" && pathname === "/api/v1/auth/login") {
        const body = await readJsonBody(req);
        const user = await adapter.findUserByIdentifier(
          body.identifier || body.userId || body.email,
        );
        if (!user) {
          return sendJson(res, 401, { error: "Account not found" });
        }
        const cred = await adapter.getUserCredential(user.id);
        if (cred) {
          const valid = verifyPassword(
            String(body.password || ""),
            cred.password_hash,
            cred.salt,
          );
          if (!valid) {
            return sendJson(res, 401, { error: "Invalid password" });
          }
        } else if (requireAuth) {
          return sendJson(res, 401, {
            error: "Password not configured for this account",
          });
        }
        const session = await adapter.createAuthSession(user.id);
        return sendJson(res, 200, {
          ok: true,
          token: session.token,
          expiresAt: session.expiresAt,
          user: {
            id: user.id,
            name: user.name,
            email: user.email || "",
            handle: user.handle,
            role: user.role,
          },
        });
      }

      if (req.method === "POST" && pathname === "/api/v1/auth/set-password") {
        const body = await readJsonBody(req);
        const snapshot = await adapter.loadWorkspaceSnapshot();
        const auth = await resolveRequestUser(
          adapter,
          req,
          url,
          snapshot,
          requireAuth,
        );
        // People set only their own password. This route used to accept any user
        // id from anyone and answer with a session for that account.
        if (requireAuth && !auth.authenticated) {
          return sendJson(res, 401, { error: "Authentication required" });
        }
        const targetUserId = body.userId || auth.userId;
        if (requireAuth && targetUserId !== auth.userId) {
          return sendJson(res, 403, {
            error: "You can only set your own password",
          });
        }
        if (!targetUserId || String(body.password || "").length < 6) {
          return sendJson(res, 400, {
            error: "Password must be at least 6 characters",
          });
        }
        const { hash, salt } = hashPassword(String(body.password));
        await adapter.setUserPassword(targetUserId, hash, salt);
        const session = await adapter.createAuthSession(targetUserId);
        return sendJson(res, 200, {
          ok: true,
          token: session.token,
          userId: targetUserId,
        });
      }

      if (req.method === "POST" && pathname === "/api/v1/auth/logout") {
        const token = extractBearerToken(req, url);
        if (token) {
          await adapter.deleteAuthSession(token);
          endEvents((sub) => sub.token === token);
        }
        return sendJson(res, 200, { ok: true });
      }

      // ---------- Google Workspace SSO (`@bolsterbuilt.com`) ----------
      const requestOrigin = (() => {
        const xfProto = String(req.headers["x-forwarded-proto"] || "")
          .split(",")[0]
          .trim();
        const xfHost = String(req.headers["x-forwarded-host"] || "")
          .split(",")[0]
          .trim();
        const host = xfHost || req.headers.host || `${HOST}:${PORT}`;
        const proto = xfProto || "http";
        return `${proto}://${host}`;
      })();

      const hook = await handleWebhook({
        req,
        pathname,
        origin: requestOrigin,
        workflows,
      });
      if (hook) return sendJson(res, hook.status, hook.body);
      const modHook = await handleModHook({
        req,
        pathname,
        query: url.searchParams,
        mods,
      });
      if (modHook) return sendJson(res, modHook.status, modHook.body);
      const productData = await products.handleData({ req, pathname });
      if (productData)
        return sendJson(res, productData.status, productData.body);

      if (req.method === "GET" && pathname === "/api/v1/auth/google/config") {
        return sendJson(res, 200, await googleSso.getConfig(requestOrigin));
      }

      if (req.method === "GET" && pathname === "/api/v1/auth/google/start") {
        try {
          const returnTo = url.searchParams.get("returnTo") || requestOrigin;
          const mode = url.searchParams.get("mode") || "";
          const desktopMode = mode === "desktop";
          const guestMode = mode === "guest";
          const started = await googleSso.createAuthorizationUrl({
            returnTo,
            requestOrigin,
            desktopMode,
            guestMode,
          });
          if (url.searchParams.get("format") === "json" || desktopMode) {
            return sendJson(res, 200, started);
          }
          res.writeHead(302, { Location: started.authUrl });
          res.end();
          return;
        } catch (err) {
          return sendJson(res, err?.statusCode || 400, {
            error:
              err instanceof Error ? err.message : "Google SSO start failed",
          });
        }
      }

      if (req.method === "GET" && pathname === "/api/v1/auth/google/poll") {
        const pollId = url.searchParams.get("pollId") || "";
        return sendJson(res, 200, googleSso.desktop.poll(pollId));
      }

      if (req.method === "GET" && pathname === "/api/v1/auth/google/callback") {
        const code = url.searchParams.get("code") || "";
        const state = url.searchParams.get("state") || "";
        const oauthError = url.searchParams.get("error") || "";
        const wantsJson = url.searchParams.get("format") === "json";
        if (oauthError) {
          googleSso.cancel(state);
          if (wantsJson) {
            return sendJson(res, 401, {
              error: `Google OAuth denied: ${oauthError}`,
            });
          }
          res.writeHead(302, {
            Location: `${requestOrigin}/#sso_error=${encodeURIComponent(oauthError)}`,
          });
          res.end();
          return;
        }
        try {
          const result = await googleSso.handleCallback({
            code,
            state,
            requestOrigin,
          });
          if ("guest" in result) {
            const cookie = createGuestCookieHeader(
              result.guest,
              guestSecret,
              requestOrigin.startsWith("https://"),
            );
            const target =
              result.returnTo && result.returnTo.startsWith("/")
                ? `${requestOrigin}${result.returnTo}`
                : result.returnTo || requestOrigin;
            res.writeHead(302, {
              Location: target,
              "Set-Cookie": cookie,
            });
            res.end();
            return;
          }
          if (wantsJson && !("desktopAnswer" in result)) {
            return sendJson(res, 200, result);
          }
          if ("desktopAnswer" in result)
            return sendPage(
              res,
              result.desktopAnswer
                ? askPage(result.desktopAnswer, result.user)
                : donePage(null),
            );
          const target = String(result.returnTo || requestOrigin).replace(
            /\/$/,
            "",
          );
          res.writeHead(302, {
            Location: `${target}/#sso_token=${encodeURIComponent(result.token)}`,
          });
          res.end();
          return;
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Google SSO sign-in failed";
          if (wantsJson) {
            return sendJson(res, err?.statusCode || 403, { error: msg });
          }
          res.writeHead(302, {
            Location: `${requestOrigin}/#sso_error=${encodeURIComponent(msg)}`,
          });
          res.end();
          return;
        }
      }

      if (
        await handlePublicShareRoute({
          req,
          res,
          pathname,
          url,
          db: adapter,
          blobStore,
          getBolsterUserId: async () =>
            (await authenticateRequest(req))?.user?.id ?? null,
          guestSecret,
        })
      ) {
        return;
      }

      if (req.method === "POST" && pathname === "/api/v1/auth/google/desktop") {
        const form = new URLSearchParams(await readTextBody(req));
        const user = googleSso.desktop.answer(
          form.get("answer"),
          form.get("allow") === "yes",
        );
        return sendPage(res, donePage(user));
      }

      if (
        req.method === "POST" &&
        pathname === "/api/v1/auth/google/exchange"
      ) {
        const body = await readJsonBody(req);
        try {
          const result = await googleSso.verifyIdTokenAndLogin(
            String(body.idToken || ""),
            requestOrigin,
          );
          return sendJson(res, 200, result);
        } catch (err) {
          return sendJson(res, err?.statusCode || 403, {
            error:
              err instanceof Error
                ? err.message
                : "Google ID token login failed",
          });
        }
      }

      // Before the workspace is loaded: a page saves with every few letters typed.
      if (pathname.startsWith("/api/v1/files")) {
        const person = await resolveRequestUser(
          adapter,
          req,
          url,
          requireAuth ? null : await adapter.loadWorkspaceSnapshot(),
          requireAuth,
        );
        const reply = await withBytes(req, (readBytes) =>
          handleFileRoute({
            req,
            url,
            userId: person.userId,
            readBody: () => readJsonBody(req),
            readBytes,
            files,
            office: options.office,
          }),
        );
        if (reply?.pieces) {
          setCors(res);
          return sendPieces(res, {
            ...reply,
            headers: {
              ...fileHeaders({
                filename: reply.file.name,
                mimeType: reply.file.mime,
              }),
              ...reply.headers,
            },
          });
        }
        if (reply?.data) {
          setCors(res);
          res.writeHead(reply.status, {
            ...fileHeaders({
              filename: reply.file.name,
              mimeType: reply.file.mime,
            }),
            ...reply.headers,
            "Content-Length": reply.data.length,
          });
          return res.end(reply.data);
        }
        if (reply?.stream) return streamLines(res, reply.stream);
        if (reply) {
          const { data, headers } = await packedJson(
            reply.body,
            req.headers["accept-encoding"],
          );
          setCors(res);
          res.writeHead(reply.status, {
            "Content-Type": "application/json; charset=utf-8",
            ...headers,
          });
          return res.end(data);
        }
      }

      if (
        await marketing.handlePublicRoute({
          req,
          res,
          pathname,
          url,
          origin: requestOrigin,
        })
      ) {
        return;
      }

      const fullSnapshot = await adapter.loadWorkspaceSnapshot();
      const mayUseThread = (threadKey, userId) =>
        !fullSnapshot ||
        !userId ||
        canUserAccessThread(fullSnapshot, threadKey, userId);
      const channelExists = (id) =>
        Boolean(fullSnapshot?.channels?.some((c) => c.id === id));
      /* A file sent in a channel is as private as the channel. Once the channel is
         gone, only whoever uploaded the file can open or delete it. */
      const mayUseBlob = (blob, userId) =>
        // What is in Files has its own permissions, which only its routes know.
        !["file", "marketing"].includes(blob.category) &&
        (!blob.channelId ||
          mayUseThread(blob.channelId, userId) ||
          (Boolean(userId) &&
            blob.uploadedBy === userId &&
            !blob.channelId.startsWith("dm:") &&
            !channelExists(blob.channelId)));
      /* Meetings and emails name a sample channel when nobody chose one. A real
         workspace does not have it, so they go to the first open channel. */
      const archiveChannel = (id) =>
        channelExists(id)
          ? id
          : fullSnapshot?.channels?.find((c) => !c.private)?.id;
      const auth = await resolveRequestUser(
        adapter,
        req,
        url,
        fullSnapshot,
        requireAuth,
      );
      // Without a session the user is only a guess, too weak to name an author.
      const speakerId = auth.authenticated ? auth.userId : null;

      if (req.method === "GET" && pathname === "/api/v1/auth/me") {
        if (!auth.userId) {
          return sendJson(res, 401, { authenticated: false, user: null });
        }
        const user = (fullSnapshot?.people || []).find(
          (p) => p.id === auth.userId,
        );
        return sendJson(res, 200, {
          authenticated: auth.authenticated,
          rbacEnforced: true,
          user: user || null,
        });
      }

      if (
        await handleCodingAiProxy({
          req,
          res,
          pathname,
          query: url.searchParams,
          resolveUserId: async (token) => {
            if (!token) return !requireAuth ? auth.userId : null;
            if (token === auth.token && auth.userId) return auth.userId;
            const session = await adapter.getAuthSession(token);
            return session?.userId ?? null;
          },
          catalog: modelCatalog,
          vault,
          modelGateway,
          sendJson,
        })
      ) {
        return;
      }

      // Everything below needs a signed-in user in production. The rule sits here,
      // once, because each route used to check for itself and most did not.
      if (requireAuth && !auth.authenticated) {
        return sendJson(res, 401, { error: "Authentication required" });
      }

      const workflowReply = await handleWorkflowRoute({
        req,
        pathname,
        userId: auth.userId,
        origin: requestOrigin,
        readBody: () => readJsonBody(req),
        workflows,
        apps,
      });
      if (workflowReply)
        return sendJson(res, workflowReply.status, workflowReply.body);

      const appReply = await handleAppRoute({
        req,
        pathname,
        userId: auth.userId,
        origin: requestOrigin,
        readBody: () => readJsonBody(req),
        apps,
      });
      if (appReply) return sendJson(res, appReply.status, appReply.body);

      const modReply = await handleModRoute({
        req,
        pathname,
        query: url.searchParams,
        userId: auth.userId,
        origin: requestOrigin,
        readBody: () => readJsonBody(req),
        mods,
      });
      if (modReply) return sendJson(res, modReply.status, modReply.body);

      const productReply = await products.handleRoute({
        req,
        pathname,
        query: url.searchParams,
        userId: auth.userId,
        readBody: () => readJsonBody(req),
      });
      if (productReply?.body?.__archiveStream) {
        setCors(res);
        res.writeHead(productReply.status, productReply.body.headers);
        for await (const chunk of productReply.body.__archiveStream) {
          if (!res.write(chunk)) {
            await new Promise((resolve) => res.once("drain", resolve));
          }
        }
        return res.end();
      }
      if (productReply)
        return sendJson(res, productReply.status, productReply.body);

      const dbReply = await databases.handleRoute({
        req,
        pathname,
        url,
        auth,
      });
      if (dbReply?.lines) {
        await dbReply.lines(startLines(res));
        return res.end();
      }
      if (dbReply) return sendJson(res, dbReply.status, dbReply.body);

      const mktReply = await marketing.handleRoute({
        req,
        pathname,
        url,
        auth,
      });
      if (mktReply) return sendJson(res, mktReply.status, mktReply.body);

      const socialReply = await social.handleRoute({
        req,
        pathname,
        url,
        auth,
      });
      if (socialReply)
        return sendJson(res, socialReply.status, socialReply.body);

      if (
        await requests.handleRoute({
          method: req.method,
          pathname,
          url,
          req,
          res,
          auth,
          readJsonBody,
          sendJson,
        })
      ) {
        return;
      }

      const stuffReply = await handleStuffRoute({
        req,
        pathname,
        query: url.searchParams,
        userId: auth.userId,
        readBody: () => readJsonBody(req),
        stuff,
      });
      if (stuffReply) return sendJson(res, stuffReply.status, stuffReply.body);

      const modelReply = await handleModelRoute({
        req,
        pathname,
        userId: auth.userId,
        readBody: () => readJsonBody(req),
        catalog: modelCatalog,
        apps,
        // A server that is not set up yet has no workspace. Without this it failed here
        // for every request, also for the one that sets it up.
        visibleAgents: (fullSnapshot?.agents ?? []).filter((a) =>
          canUserAccessAgent(a, auth.userId),
        ),
      });
      if (modelReply) return sendJson(res, modelReply.status, modelReply.body);

      if (req.method === "GET" && pathname === "/api/v1/db/stats") {
        return sendJson(res, 200, await adapter.getStats());
      }

      // ---------- Permission-Scoped Real-Time SSE Stream ----------
      if (req.method === "GET" && pathname === "/api/v1/events") {
        setCors(res);
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        const subscriber = { res, userId: auth.userId, token: auth.token };
        sseClients.add(subscriber);
        res.write(
          `event: connected\ndata: ${JSON.stringify({ ok: true, userId: auth.userId })}\n\n`,
        );
        req.on("close", () => sseClients.delete(subscriber));
        return;
      }

      // ---------- RBAC-Filtered Workspace Bootstrap ----------
      if (req.method === "GET" && pathname === "/api/v1/workspace") {
        if (!fullSnapshot) {
          return sendJson(res, 200, {
            workspace: null,
            db: await adapter.getStats(),
          });
        }
        let effectiveSnapshot = fullSnapshot;
        if ((fullSnapshot.agents || []).length === 0 && auth.userId) {
          await ensureWorkspaceDefaults(adapter, auth.userId);
          effectiveSnapshot =
            (await adapter.loadWorkspaceSnapshot()) || fullSnapshot;
        }
        const scoped = auth.userId
          ? filterWorkspaceForUser(effectiveSnapshot, auth.userId)
          : effectiveSnapshot;
        return sendJson(res, 200, {
          workspace: scoped,
          rbacEnforced: true,
          authenticated: auth.authenticated,
          db: await adapter.getStats(),
        });
      }

      /* Pages opened before an update still send their whole view of the
         workspace. Saving that deleted other people's channels and messages. */
      if (req.method === "PUT" && pathname === "/api/v1/workspace")
        return sendJson(res, 410, {
          error: "HQ was updated. Reload this page to save your changes.",
        });

      if (req.method === "POST" && pathname === "/api/v1/workspace/setup") {
        const { workspace, replace } = await readJsonBody(req);
        // Starting over is only for one person's own computer, never for a server
        // that a company signs in to.
        const done = await adapter.setUpWorkspace(workspace ?? {}, {
          replace: Boolean(replace) && !requireAuth,
        });
        if (!done)
          return sendJson(res, 409, {
            error: "This workspace is already set up",
          });
        broadcastScopedEvent("workspace_refresh", {});
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === "POST" && pathname === "/api/v1/workspace/changes") {
        const { change } = await readJsonBody(req);
        // Without sign-in there are no accounts, and the person on screen is
        // whoever was picked last.
        if (
          !requireAuth &&
          !auth.authenticated &&
          change?.collection === "settings" &&
          fullSnapshot?.people.some((p) => p.id === change.set?.currentUserId)
        )
          await adapter.setMeta("currentUserId", change.set.currentUserId);
        const result = await applyChange(adapter, change, auth.userId ?? "", {
          signInRequired: requireAuth,
        });
        if (result.status === "refused")
          return sendJson(res, 409, { error: result.error });
        if (result.status === "applied") {
          const { collection, key, op } = result.change;
          const removed = op === "delete" ? collection : null;
          if (removed === "channels")
            // Nobody could open them any more, and they would be kept for good.
            for (const { id } of await adapter.queryAll(
              "SELECT id FROM blob_objects WHERE channel_id = ? AND category = 'chat'",
              [key],
            ))
              await blobStore.deleteBlob(id);
          if (removed === "people") {
            endEvents((sub) => sub.userId === key);
            await mods.forgetPerson(key);
            await files.forgetPerson(key);
          }
          if (["people", "connectedRepos"].includes(collection))
            await files.peopleChanged();
          const { sees, moved } = whoLostOrGained(result, fullSnapshot);
          broadcastScopedEvent(
            "workspace_changed",
            { change: result.change },
            sees,
          );
          // What opened or closed for them is more than this one change.
          broadcastScopedEvent(
            "workspace_refresh",
            {},
            // Its tasks went with it or are now in no channel.
            removed === "channels" ? sees : moved,
          );
        }
        return sendJson(res, 200, { ok: true, status: result.status });
      }

      if (req.method === "POST" && pathname === "/api/v1/messages") {
        const { threadKey, message: post } = await readJsonBody(req);
        if (
          fullSnapshot &&
          auth.userId &&
          !canUserAccessThread(fullSnapshot, threadKey, auth.userId)
        ) {
          return sendJson(res, 403, {
            error: "Forbidden: no access to this channel or agent",
          });
        }
        const { message, status, error } = acceptMessage(
          fullSnapshot,
          speakerId,
          post,
        );
        if (!message) return sendJson(res, status, { error });
        const before = await adapter.getMessage(message.id);
        // Otherwise anyone who knows a message's id could replace its words, even
        // in a private channel, by posting it somewhere else.
        if (
          before &&
          !mayResend(fullSnapshot, speakerId, before, threadKey, message)
        )
          return sendJson(res, 409, { error: "This message already exists" });
        if (before?.is_agent) message.text = before.body;
        await adapter.insertMessage(threadKey, message);
        await chatReview.wrote(threadKey, message.id);
        // A device that queued a message may have saved it here before it was
        // edited and sent. Marked like any edit, so nobody can change their words
        // unnoticed. An agent's words stay as they first were.
        if (before && before.body !== message.text) {
          const patch = { text: message.text, edited: true };
          await adapter.updateMessage(message.id, patch);
          broadcastScopedEvent(
            "message_updated",
            { threadKey, msgId: message.id, patch },
            (uid) => mayUseThread(threadKey, uid),
          );
        }
        workflows.messagePosted(threadKey, message);
        const stats = await adapter.getStats();
        const latestSnap =
          (await adapter.loadWorkspaceSnapshot()) || fullSnapshot;
        broadcastScopedEvent(
          "message_created",
          { threadKey, message, db: stats },
          (uid) =>
            !latestSnap ||
            !uid ||
            canUserAccessThread(latestSnap, threadKey, uid),
        );
        return sendJson(res, 200, { ok: true, threadKey, message, db: stats });
      }

      if (pathname.startsWith("/api/v1/messages/")) {
        const [msgId, action] = pathname
          .slice("/api/v1/messages/".length)
          .split("/")
          .map(decodeURIComponent);
        const existing = await adapter.getMessage(msgId);
        // The same answer whether it is missing or private, so nobody learns that
        // a private message exists. Any signed-in person used to be able to change
        // it, and everyone was sent the new text.
        if (!existing || !mayUseThread(existing.thread_key, auth.userId))
          return sendJson(res, 404, { error: "Message not found" });
        const threadKey = existing.thread_key;
        const inThread = (uid) => mayUseThread(threadKey, uid);

        if (req.method === "POST" && action === "replies") {
          const body = await readJsonBody(req);
          const { reply, status, error } = acceptReply(
            fullSnapshot,
            speakerId,
            body.reply,
          );
          if (!reply) return sendJson(res, status, { error });
          // Added to what is there. Sending the whole thread back would lose a
          // reply someone else sent at the same moment.
          await adapter.addReply(msgId, reply);
          await chatReview.wrote(threadKey, msgId);
          broadcastScopedEvent(
            "reply_created",
            { threadKey, msgId, reply },
            inThread,
          );
          return sendJson(res, 200, { ok: true, msgId, reply });
        }
        if (req.method === "PATCH" && !action) {
          const { changeId, ...asked } = await readJsonBody(req);
          const patch = acceptPatch(fullSnapshot, speakerId, existing, asked);
          if (!patch)
            return sendJson(res, 403, {
              error: "Only its author can change a message",
            });
          await adapter.updateMessage(msgId, patch);
          if (patch.text !== undefined) {
            await chatReview.wrote(threadKey, msgId);
            await deleteDroppedFiles({
              db: adapter,
              blobs: blobStore,
              before: existing.body,
              after: patch.text,
              userId: auth.userId,
            });
          }
          broadcastScopedEvent(
            "message_updated",
            { threadKey, msgId, patch, changeId },
            inThread,
          );
          return sendJson(res, 200, { ok: true, msgId });
        }
        if (req.method === "POST" && action === "reactions") {
          const { label, on, changeId } = await readJsonBody(req);
          if (typeof label !== "string" || !label || label.length > 40)
            return sendJson(res, 400, { error: "A reaction needs a label" });
          const reactions = await adapter.updateReactions(msgId, (now) =>
            react(now, auth.userId ?? "", label, Boolean(on)),
          );
          broadcastScopedEvent(
            "message_updated",
            (uid) => ({
              threadKey,
              msgId,
              patch: { reactions: reactionsSeenBy(reactions, uid) },
              changeId,
            }),
            inThread,
          );
          return sendJson(res, 200, { ok: true, msgId });
        }
        // With "page", also the page that HQ saved from here and tells about in it.
        if (req.method === "DELETE" && [undefined, "page"].includes(action)) {
          // Anyone in the channel may remove an agent's message.
          if (
            !existing.is_agent &&
            !isAuthor(fullSnapshot, speakerId, existing)
          )
            return sendJson(res, 403, {
              error: "Only its author can delete a message",
            });
          if (action === "page") {
            // Everyone can read an open channel, and it is not up to any one of them
            // to delete a page for all.
            if (fullSnapshot && isOpenThread(fullSnapshot, threadKey))
              return sendJson(res, 403, {
                error: "Open the page and move it to the trash instead",
              });
            await savedPages.takeBack(existing);
          }
          await adapter.deleteMessage(msgId);
          await deleteDroppedFiles({
            db: adapter,
            blobs: blobStore,
            before: existing.body,
            replies: JSON.parse(existing.replies_json || "[]"),
            people: fullSnapshot?.people,
            after: "",
            userId: auth.userId,
          });
          broadcastScopedEvent(
            "message_deleted",
            { msgId, changeId: url.searchParams.get("changeId") },
            inThread,
          );
          return sendJson(res, 200, { ok: true, msgId });
        }
      }

      // ---------- Server-Enforced Federated Git Brain ----------
      if (req.method === "POST" && pathname === "/api/v1/brain/remember") {
        const body = await readJsonBody(req);
        if (fullSnapshot && auth.userId) {
          const allowed = getAuthorizedBrainRepoIdsForUser(
            fullSnapshot,
            auth.userId,
          );
          if (!allowed.includes(body.repoId)) {
            return sendJson(res, 403, {
              error: `Forbidden: no write access to brain repo ${body.repoId}`,
            });
          }
        }
        const { repoId, relPath, title, content, commitMessage } = body;
        const result = await rememberToBrain(
          {
            repoId,
            relPath,
            title,
            content,
            commitMessage,
            // Who it says it is from does not count when it is known who sent it.
            author: speakerId ?? body.author,
          },
          speakerId,
        );
        return sendJson(res, 200, result);
      }

      if (req.method === "POST" && pathname === "/api/v1/brain/search") {
        const body = await readJsonBody(req);
        // Never trust client-supplied allowedRepoIds alone: intersect with server RBAC!
        let allowedRepoIds = body.allowedRepoIds || [];
        if (fullSnapshot && auth.userId) {
          const serverAllowed = getAuthorizedBrainRepoIdsForUser(
            fullSnapshot,
            auth.userId,
          );
          // An empty list is an answer too: this agent may use no brain here. It used
          // to mean all that the person can read, so in an open channel an agent on
          // their computer told everyone what a private brain says.
          allowedRepoIds = Array.isArray(body.allowedRepoIds)
            ? body.allowedRepoIds.filter((id) => serverAllowed.includes(id))
            : serverAllowed;
        }
        const hits = searchBrain({
          query: body.query,
          allowedRepoIds,
          limit: body.limit,
        });
        return sendJson(res, 200, { hits, enforcedRepoIds: allowedRepoIds });
      }

      if (req.method === "GET" && pathname === "/api/v1/brain/commits") {
        const repoId = url.searchParams.get("repoId") || "repo-brain-pub";
        if (fullSnapshot && auth.userId) {
          const allowed = getAuthorizedBrainRepoIdsForUser(
            fullSnapshot,
            auth.userId,
          );
          if (!allowed.includes(repoId)) {
            return sendJson(res, 403, {
              error: `Forbidden: no read access to brain repo ${repoId}`,
            });
          }
        }
        const limit = Number(url.searchParams.get("limit") || 12);
        return sendJson(res, 200, { commits: listCommits(repoId, limit) });
      }

      // ---------- Offline Outbox Sync Endpoint ----------
      if (req.method === "POST" && pathname === "/api/v1/sync") {
        const mutation = await readJsonBody(req);
        await adapter.recordSyncAudit(mutation);
        if (mutation.kind === "brain_remember" && mutation.payload) {
          const p = mutation.payload;
          if (fullSnapshot && auth.userId) {
            const allowed = getAuthorizedBrainRepoIdsForUser(
              fullSnapshot,
              auth.userId,
            );
            if (!allowed.includes(p.repoId)) {
              return sendJson(res, 403, {
                error: "Forbidden: unauthorized brain repository",
              });
            }
          }
          const commit = await rememberToBrain(
            {
              repoId: p.repoId,
              relPath: p.path,
              title: p.title,
              content: p.summary,
              author: speakerId ?? p.author,
            },
            speakerId,
          );
          return sendJson(res, 200, {
            ok: true,
            commit,
            db: await adapter.getStats(),
          });
        }
        return sendJson(res, 200, {
          ok: true,
          syncedAt: new Date().toISOString(),
          db: await adapter.getStats(),
        });
      }

      // ---------- Milestone 2: S3 / Local Blob Store (`brain-blob://`) ----------
      if (req.method === "GET" && pathname === "/api/v1/blobs/status") {
        return sendJson(res, 200, await blobStore.getPublicS3Status());
      }

      if (req.method === "PUT" && pathname === "/api/v1/blobs/config") {
        await mustBeAdmin(auth.userId, "change where files are kept");
        const body = await readJsonBody(req);
        const status = await blobStore.updateS3Config(body, auth.userId);
        apps.changed();
        return sendJson(res, 200, status);
      }

      if (req.method === "GET" && pathname === "/api/v1/blobs") {
        const category = url.searchParams.get("category") || undefined;
        const authorizedBrainRepoIds =
          fullSnapshot && auth.userId
            ? getAuthorizedBrainRepoIdsForUser(fullSnapshot, auth.userId)
            : undefined;
        const blobs = await blobStore.listBlobs({
          category,
          authorizedBrainRepoIds,
        });
        return sendJson(res, 200, {
          blobs: blobs.filter((b) => mayUseBlob(b, auth.userId)),
        });
      }

      if (req.method === "POST" && pathname === "/api/v1/blobs") {
        const body = await readJsonBody(req);
        if (!mayUseBlob({ channelId: body.channelId }, auth.userId))
          return sendJson(res, 403, {
            error: "Forbidden: no access to this channel or agent",
          });
        const contentBuffer = body.contentBase64
          ? Buffer.from(body.contentBase64, "base64")
          : Buffer.from(String(body.contentText || ""), "utf8");
        const blob = await blobStore.putBlob({
          filename: body.filename || "artifact.txt",
          contentBuffer,
          mimeType: body.mimeType || "text/plain; charset=utf-8",
          category: body.category || "artifact",
          retentionPolicy: body.retentionPolicy || "never",
          brainRepoId: body.brainRepoId || null,
          channelId: body.channelId || null,
          uploadedBy: auth.userId || "system",
          metadata: body.metadata || {},
        });
        broadcastScopedEvent("blob.uploaded", { blob }, (uid) =>
          mayUseBlob(blob, uid),
        );
        return sendJson(res, 200, { ok: true, blob });
      }

      if (req.method === "POST" && pathname === "/api/v1/blobs/sweep") {
        const result = await blobStore.sweepExpiredBlobs();
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "GET" && pathname.startsWith("/api/v1/blobs/")) {
        const blobId = decodeURIComponent(
          pathname.slice("/api/v1/blobs/".length),
        );
        const found = await blobStore.getBlob(blobId);
        if (!found || !mayUseBlob(found.meta, auth.userId))
          return sendJson(res, 404, { error: "Blob not found" });
        if (
          found.meta.brainRepoId &&
          fullSnapshot &&
          auth.userId &&
          !getAuthorizedBrainRepoIdsForUser(fullSnapshot, auth.userId).includes(
            found.meta.brainRepoId,
          )
        ) {
          return sendJson(res, 403, { error: "Forbidden: restricted blob" });
        }
        setCors(res);
        res.writeHead(200, {
          ...fileHeaders(found.meta),
          "Content-Length": found.data.length,
          ETag: `"${found.meta.sha256}"`,
        });
        res.end(found.data);
        return;
      }

      if (req.method === "DELETE" && pathname.startsWith("/api/v1/blobs/")) {
        const blobId = blobIdOf(
          decodeURIComponent(pathname.slice("/api/v1/blobs/".length)),
        );
        const row = await adapter.queryOne(
          "SELECT channel_id, category, uploaded_by FROM blob_objects WHERE id = ?",
          [blobId],
        );
        // Files in messages belong to whoever sent them. Others are shared work.
        const sentByOther =
          row?.category === "chat" &&
          auth.userId &&
          row.uploaded_by !== auth.userId;
        if (
          !row ||
          sentByOther ||
          !mayUseBlob(
            {
              category: row.category,
              channelId: row.channel_id,
              uploadedBy: row.uploaded_by,
            },
            auth.userId,
          )
        )
          return sendJson(res, 404, { ok: false, id: blobId });
        const deleted = await blobStore.deleteBlob(blobId);
        return sendJson(res, deleted ? 200 : 404, { ok: deleted, id: blobId });
      }

      // ---------- Milestone 2: Zero-Context AES-256-GCM Credential Vault ----------
      if (req.method === "GET" && pathname === "/api/v1/vault/secrets") {
        return sendJson(res, 200, {
          secrets: await vault.listSecrets(),
        });
      }

      if (req.method === "POST" && pathname === "/api/v1/vault/secrets") {
        await mustBeAdmin(auth.userId, "change keys");
        const body = await readJsonBody(req);
        // Agents find an AI account by its provider, and one typed here before Apps can
        // have any name. Saving another kind of key under that name used to disconnect
        // the account, with a message that all was well.
        const account = providerById(await vault.providerOf(body.handle));
        if (account && account.id !== body.provider)
          return sendJson(res, 409, {
            error: `${account.label} is connected in Apps now. Put the new key in there.`,
          });
        const saved = await vault.setSecret({
          ...body,
          actorId: auth.userId || "system",
        });
        apps.changed();
        return sendJson(res, 200, { ok: true, secret: saved });
      }

      if (req.method === "DELETE" && pathname === "/api/v1/vault/secrets") {
        await mustBeAdmin(auth.userId, "change keys");
        const handle = url.searchParams.get("handle") || "";
        await vault.deleteSecret(handle, auth.userId || "system");
        apps.changed();
        return sendJson(res, 200, { ok: true, handle });
      }

      if (req.method === "POST" && pathname === "/api/v1/vault/proxy") {
        const body = await readJsonBody(req);
        const proxied = await vault.proxyRequest({
          ...body,
          actorId: auth.userId || "system",
        });
        return sendJson(res, 200, proxied);
      }

      if (req.method === "GET" && pathname === "/api/v1/vault/audit") {
        const limit = Number(url.searchParams.get("limit") || 40);
        return sendJson(res, 200, {
          entries: await vault.getAuditLog(limit),
        });
      }

      // ---------- Milestone 2: Multi-Subscription AI Gateway & Agent Invocation ----------
      if (req.method === "GET" && pathname === "/api/v1/ai/usage") {
        return sendJson(res, 200, await modelGateway.getUsageSummary());
      }

      if (req.method === "POST" && pathname === "/api/v1/ai/complete") {
        const body = await readJsonBody(req);
        // The answer names the model used, and a private agent's is private.
        const agent = fullSnapshot.agents.find(
          (a) => a.id === body.agentId || a.handle === `@${body.agentId}`,
        );
        if (agent && !canUserAccessAgent(agent, auth.userId))
          return sendJson(res, 404, { error: "That agent does not exist" });
        const result = await modelGateway.complete({
          ...body,
          userId: auth.userId || "system",
        });
        return sendJson(res, 200, result);
      }

      const agentReply = await handleAgentRoute({
        req,
        pathname,
        userId: auth.userId,
        workspace: fullSnapshot,
        readBody: () => readJsonBody(req),
        agents,
      });
      if (agentReply?.stream) {
        await agentReply.stream(startLines(res));
        return res.end();
      }
      if (agentReply) return sendJson(res, agentReply.status, agentReply.body);
      const oldAgentReply = await handleOldAgentRoute({
        req,
        pathname,
        userId: auth.userId,
        workspace: fullSnapshot,
        readBody: () => readJsonBody(req),
        agents,
      });
      if (oldAgentReply) {
        await oldAgentReply.events(startEvents(res));
        return res.end();
      }

      if (req.method === "POST" && pathname === "/api/v1/agents/call") {
        const body = await readJsonBody(req);
        try {
          const out = await agents.invoke({
            agentId: body.targetAgentId || body.target || body.agentId,
            callerAgentId: body.callerAgentId || body.caller || "coder",
            prompt: body.prompt || "",
            userId: auth.userId,
            threadKey: body.threadKey,
            fullSnapshot,
            provider: body.provider,
            model: body.model,
            maxTokens: body.maxTokens,
          });
          return sendJson(res, 200, { ok: true, ...out });
        } catch (err) {
          return sendJson(res, err?.statusCode || 400, {
            error: err instanceof Error ? err.message : "agent_call failed",
          });
        }
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/agents/") &&
        pathname.endsWith("/stream")
      ) {
        const agentId = decodeURIComponent(
          pathname.slice("/api/v1/agents/".length, -"/stream".length),
        );
        const body = await readJsonBody(req);
        const cleanId = String(agentId || "")
          .replace(/^@/, "")
          .trim();
        const targetAgent = fullSnapshot?.agents?.find(
          (a) => a.id === cleanId || a.handle === `@${cleanId}`,
        );
        if (
          targetAgent &&
          fullSnapshot &&
          auth.userId &&
          !canUserAccessAgent(targetAgent, auth.userId)
        ) {
          return sendJson(res, 403, {
            error: `Forbidden: no access to agent ${targetAgent.handle}`,
          });
        }

        const emit = startEvents(res);
        emit("start", {
          agentId: cleanId,
          harness: targetAgent?.harness || "default",
        });
        try {
          const out = await agents.invoke({
            agentId: cleanId,
            prompt: body.prompt || "",
            userId: auth.userId,
            threadKey: body.threadKey,
            fullSnapshot,
            provider: body.provider,
            model: body.model,
            maxTokens: body.maxTokens,
            onDelta: (chunk) => emit("delta", { text: chunk }),
            onTool: (toolEvent) => emit("tool", toolEvent),
          });
          emit("done", out);
        } catch (err) {
          emit("error", {
            error: err instanceof Error ? err.message : "Agent stream failed",
          });
        }
        res.end();
        return;
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/agents/") &&
        pathname.endsWith("/invoke")
      ) {
        const agentId = decodeURIComponent(
          pathname.slice("/api/v1/agents/".length, -"/invoke".length),
        );
        const body = await readJsonBody(req);
        try {
          const out = await agents.invoke({
            agentId,
            prompt: body.prompt || "",
            userId: auth.userId,
            threadKey: body.threadKey,
            fullSnapshot,
            provider: body.provider,
            model: body.model,
            maxTokens: body.maxTokens,
          });
          return sendJson(res, 200, out);
        } catch (err) {
          return sendJson(res, err?.statusCode || 400, {
            error: err instanceof Error ? err.message : "Agent invoke failed",
          });
        }
      }

      // ---------- Milestone 2: Cron Routines Engine ----------
      // A brief holds tasks of the channel it is posted in.
      const mayOpenRoutine = (target) => {
        const id = String(target).replace(/^#/, "");
        return !channelExists(id) || mayUseThread(id, auth.userId);
      };
      if (req.method === "GET" && pathname === "/api/v1/routines/runs") {
        const limit = Number(url.searchParams.get("limit") || 30);
        const runs = await routineEngine.listRuns(limit);
        return sendJson(res, 200, {
          runs: runs.filter((r) => mayOpenRoutine(r.channelId)),
        });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/routines/") &&
        pathname.endsWith("/run")
      ) {
        const routineId = decodeURIComponent(
          pathname.slice("/api/v1/routines/".length, -"/run".length),
        );
        const target = fullSnapshot?.routines?.find(
          (r) => r.id === routineId,
        )?.target;
        if (target && !mayOpenRoutine(target))
          return sendJson(res, 404, { error: "Routine not found" });
        const run = await routineEngine.runRoutine(routineId, {
          triggerSource: "manual",
          actorId: auth.userId || "system",
        });
        return sendJson(res, 200, { ok: true, run });
      }

      // ---------- Milestone 2: First-Class Ingestion (Meetings, Email, Git, Ads) ----------
      if (req.method === "GET" && pathname === "/api/v1/ingest/events") {
        const limit = Number(url.searchParams.get("limit") || 40);
        return sendJson(res, 200, {
          events: await ingestion.listEvents(limit),
        });
      }

      if (
        req.method === "POST" &&
        (pathname === "/api/v1/ingest/meeting" ||
          pathname.startsWith("/api/v1/webhooks/meetings/"))
      ) {
        const body = await readJsonBody(req);
        const provider = pathname.startsWith("/api/v1/webhooks/meetings/")
          ? decodeURIComponent(
              pathname.slice("/api/v1/webhooks/meetings/".length),
            )
          : body.provider || "gmeet";
        const result = await ingestion.ingestMeeting({
          ...body,
          channelId: archiveChannel(body.channelId),
          provider,
          brainRepoId: body.brainRepoId || "repo-brain-pub",
          actorId: auth.userId || "webhook",
        });
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (
        req.method === "POST" &&
        (pathname === "/api/v1/ingest/email" ||
          pathname.startsWith("/api/v1/webhooks/email/"))
      ) {
        const body = await readJsonBody(req);
        const provider = pathname.startsWith("/api/v1/webhooks/email/")
          ? decodeURIComponent(pathname.slice("/api/v1/webhooks/email/".length))
          : body.provider || "google";
        const result = await ingestion.ingestEmail({
          ...body,
          channelId: archiveChannel(body.channelId),
          provider,
          brainRepoId: body.brainRepoId || "repo-brain-pub",
          recipientUserId: body.recipientUserId || auth.userId || "sarah",
        });
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/api/v1/git/sync") {
        const body = await readJsonBody(req);
        const result = await ingestion.syncGitRepo(
          body,
          auth.userId || "system",
        );
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/api/v1/ads/experiments") {
        const body = await readJsonBody(req);
        const exp = await ingestion.recordAdExperiment(body);
        broadcastScopedEvent("ads.updated", { experiment: exp });
        return sendJson(res, 200, { ok: true, experiment: exp });
      }

      // ---------- Milestone 3: Git-Backed Ad-Hoc Artifact Repos & Comments ----------
      if (req.method === "GET" && pathname === "/api/v1/artifacts") {
        return sendJson(res, 200, {
          artifacts: await artifactService.listArtifacts(),
        });
      }

      if (req.method === "POST" && pathname === "/api/v1/artifacts") {
        const body = await readJsonBody(req);
        const artifact = await artifactService.createArtifact({
          ...body,
          actorId: auth.userId || "system",
        });
        return sendJson(res, 200, { ok: true, artifact });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/artifacts/") &&
        pathname.endsWith("/comments")
      ) {
        const artifactId = decodeURIComponent(
          pathname.slice("/api/v1/artifacts/".length, -"/comments".length),
        );
        const body = await readJsonBody(req);
        const author = fullSnapshot?.people?.find((p) => p.id === auth.userId);
        const comment = await artifactService.addComment({
          artifactId,
          authorId: auth.userId || "system",
          authorName: author?.name || body.authorName || "Teammate",
          body: body.body,
          xPct: body.xPct ?? null,
          yPct: body.yPct ?? null,
        });
        return sendJson(res, 200, { ok: true, comment });
      }

      if (
        req.method === "PATCH" &&
        pathname.startsWith("/api/v1/artifacts/comments/")
      ) {
        const commentId = decodeURIComponent(
          pathname.slice("/api/v1/artifacts/comments/".length),
        );
        const body = await readJsonBody(req);
        const updated = await artifactService.toggleCommentResolved(
          commentId,
          Boolean(body.resolved),
        );
        return sendJson(res, 200, { ok: true, comment: updated });
      }

      if (req.method === "GET" && pathname.startsWith("/api/v1/artifacts/")) {
        const id = decodeURIComponent(
          pathname.slice("/api/v1/artifacts/".length),
        );
        const artifact = await artifactService.getArtifact(id);
        if (!artifact)
          return sendJson(res, 404, { error: "Artifact not found" });
        return sendJson(res, 200, { artifact });
      }

      if (req.method === "PUT" && pathname.startsWith("/api/v1/artifacts/")) {
        const id = decodeURIComponent(
          pathname.slice("/api/v1/artifacts/".length),
        );
        const body = await readJsonBody(req);
        const artifact = await artifactService.updateArtifactCode({
          id,
          ...body,
          actorId: auth.userId || "system",
        });
        return sendJson(res, 200, { ok: true, artifact });
      }

      if (req.method === "GET" && pathname === "/api/v1/git/worktrees") {
        return sendJson(res, 200, {
          worktrees: artifactService.listWorkspaceWorktrees(),
        });
      }

      // ---------- Milestone 3: Live Server-Side Browser QA Runner ----------
      if (req.method === "GET" && pathname === "/api/v1/browser/runs") {
        const limit = Number(url.searchParams.get("limit") || 20);
        return sendJson(res, 200, { runs: await browserQa.listRuns(limit) });
      }

      if (req.method === "POST" && pathname === "/api/v1/browser/qa") {
        const body = await readJsonBody(req);
        const run = await browserQa.runQaAudit({
          ...body,
          actorId: auth.userId || "system",
        });
        return sendJson(res, 200, { ok: true, run });
      }

      // ---------- Milestone 3: Persistent Dual-Mode Design Canvas ----------
      if (req.method === "GET" && pathname === "/api/v1/design/frames") {
        const mode = url.searchParams.get("mode") || undefined;
        return sendJson(res, 200, {
          frames: await designCanvas.listFrames(mode),
        });
      }

      if (req.method === "POST" && pathname === "/api/v1/design/frames") {
        const body = await readJsonBody(req);
        const frame = await designCanvas.createFrame(body);
        return sendJson(res, 200, { ok: true, frame });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/design/frames/") &&
        pathname.endsWith("/approve")
      ) {
        const id = decodeURIComponent(
          pathname.slice("/api/v1/design/frames/".length, -"/approve".length),
        );
        const frame = await designCanvas.approveFrame(
          id,
          auth.userId || "sarah",
        );
        return sendJson(res, 200, { ok: true, frame });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/design/frames/") &&
        pathname.endsWith("/handoff")
      ) {
        const id = decodeURIComponent(
          pathname.slice("/api/v1/design/frames/".length, -"/handoff".length),
        );
        const body = await readJsonBody(req);
        const result = await designCanvas.handoffFrame(id, {
          actorId: auth.userId || "sarah",
          targetChannelId: body.channelId,
        });
        return sendJson(res, 200, result);
      }

      if (
        req.method === "PUT" &&
        pathname.startsWith("/api/v1/design/frames/")
      ) {
        const id = decodeURIComponent(
          pathname.slice("/api/v1/design/frames/".length),
        );
        const body = await readJsonBody(req);
        const frame = await designCanvas.updateFrame(id, body);
        return sendJson(res, 200, { ok: true, frame });
      }

      // ---------- Milestone 4: Real-Time Presence, Typing & Granular Doll Sync ----------
      if (req.method === "POST" && pathname === "/api/v1/presence/heartbeat") {
        const body = await readJsonBody(req);
        const targetUserId = auth.userId || body.userId;
        if (!targetUserId) {
          return sendJson(res, 400, { error: "userId required" });
        }
        // Everyone sees where someone is, so a private channel is not named.
        const inPrivate = fullSnapshot?.channels.some(
          (c) => c.private && c.id === body.channelId,
        );
        const updated = await adapter.updateUserPresence(targetUserId, {
          activity: inPrivate ? "Online" : body.activity,
          channelId: inPrivate ? null : body.channelId,
          online: body.online ?? true,
        });
        if (updated) {
          broadcastScopedEvent("presence_updated", updated);
        }
        return sendJson(res, 200, { ok: true, presence: updated });
      }

      if (req.method === "POST" && pathname === "/api/v1/presence/typing") {
        const body = await readJsonBody(req);
        const threadKey = String(body.threadKey || "");
        if (!threadKey) {
          return sendJson(res, 400, { error: "threadKey required" });
        }
        if (
          fullSnapshot &&
          auth.userId &&
          !canUserAccessThread(fullSnapshot, threadKey, auth.userId)
        ) {
          return sendJson(res, 403, { error: "Forbidden thread" });
        }
        const author = fullSnapshot?.people?.find((p) => p.id === auth.userId);
        broadcastScopedEvent(
          "typing_indicator",
          {
            threadKey,
            userId: auth.userId || "unknown",
            userName: author?.name || "Teammate",
            isTyping: Boolean(body.isTyping),
          },
          (subUserId) =>
            !fullSnapshot ||
            !subUserId ||
            canUserAccessThread(fullSnapshot, threadKey, subUserId),
        );
        return sendJson(res, 200, { ok: true });
      }

      // ---------- Milestone 4: Canonical Git-Backed Brand System Tokens ----------
      if (req.method === "GET" && pathname === "/api/v1/brand/tokens") {
        return sendJson(res, 200, { tokens: await brandService.getTokens() });
      }

      if (req.method === "PUT" && pathname === "/api/v1/brand/tokens") {
        const body = await readJsonBody(req);
        const tokens = await brandService.saveTokens(
          body,
          auth.userId || "system",
        );
        return sendJson(res, 200, { ok: true, tokens });
      }

      // ---------- Google Workspace SSO Admin Config ----------
      if (req.method === "PUT" && pathname === "/api/v1/auth/google/config") {
        // It decides who can get in at all. Anyone signed in used to be able to.
        if (!(await mayDo(auth.userId, "admin")))
          return sendJson(res, 403, {
            error: "Only an admin can change how people sign in",
          });
        const body = await readJsonBody(req);
        const cfg = await googleSso.saveConfig(
          body,
          auth.userId || "system",
          requestOrigin,
        );
        apps.changed();
        return sendJson(res, 200, { ok: true, config: cfg });
      }

      // ---------- oi-kit StateMachine, Sub-Agents & Approval Workflows ----------
      if (req.method === "GET" && pathname === "/api/v1/oikit/workflows") {
        const limit = Number(url.searchParams.get("limit") || 25);
        const workflows = await oiKitRuntime.listWorkflows({
          userId: auth.userId || undefined,
          limit,
        });
        return sendJson(res, 200, { workflows });
      }

      if (req.method === "POST" && pathname === "/api/v1/oikit/workflows") {
        const body = await readJsonBody(req);
        try {
          const workflow = await oiKitRuntime.startWorkflow({
            agentId: body.agentId || "coder",
            goal: body.goal || "",
            userId: auth.userId || "system",
            channelId: body.channelId || null,
            maxTurns: body.maxTurns,
            requireApprovals: body.requireApprovals !== false,
            subagents: body.subagents || [],
            proposedTools: body.proposedTools || [],
            postToChannel: Boolean(body.postToChannel),
            fullSnapshot,
          });
          return sendJson(res, 200, { ok: true, workflow });
        } catch (err) {
          return sendJson(res, err?.statusCode || 400, {
            error:
              err instanceof Error ? err.message : "oi-kit workflow failed",
          });
        }
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/oikit/workflows/") &&
        pathname.endsWith("/approve")
      ) {
        const sessionId = decodeURIComponent(
          pathname.slice("/api/v1/oikit/workflows/".length, -"/approve".length),
        );
        const body = await readJsonBody(req);
        try {
          const workflow = await oiKitRuntime.decideApproval({
            sessionId,
            approvalId: body.approvalId,
            decision: body.decision || "approve",
            actorId: auth.userId || "system",
            note: body.note || "",
          });
          return sendJson(res, 200, { ok: true, workflow });
        } catch (err) {
          return sendJson(res, err?.statusCode || 400, {
            error: err instanceof Error ? err.message : "Approval failed",
          });
        }
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/oikit/workflows/") &&
        pathname.endsWith("/cancel")
      ) {
        const sessionId = decodeURIComponent(
          pathname.slice("/api/v1/oikit/workflows/".length, -"/cancel".length),
        );
        try {
          const workflow = await oiKitRuntime.cancelWorkflow(
            sessionId,
            auth.userId || "system",
          );
          return sendJson(res, 200, { ok: true, workflow });
        } catch (err) {
          return sendJson(res, err?.statusCode || 400, {
            error: err instanceof Error ? err.message : "Cancel failed",
          });
        }
      }

      // ---------- Unified Org Governance, Needs You, Browser Broker, Public Share & Quotas ----------
      if (req.method === "GET" && pathname === "/api/v1/governance") {
        const [policy, grants, brainSync, needsYou] = await Promise.all([
          orgGovernance.getPolicy(),
          orgGovernance.listGrants(),
          orgGovernance.listBrainSync(),
          orgGovernance.listNeedsYou(fullSnapshot),
        ]);
        return sendJson(res, 200, {
          policy,
          grants,
          brainSync,
          needsYou,
          mcpEndpoint: `${requestOrigin}/api/v1/mcp`,
        });
      }

      if (req.method === "PUT" && pathname === "/api/v1/governance/policy") {
        await mustBeAdmin(auth.userId, "change what needs approval");
        const body = await readJsonBody(req);
        const policy = await orgGovernance.setTierPolicy(body.tier, body.mode);
        return sendJson(res, 200, { ok: true, policy });
      }

      if (req.method === "POST" && pathname === "/api/v1/governance/grants") {
        await mustBeAdmin(auth.userId, "let agents act without approval");
        const body = await readJsonBody(req);
        const actor = fullSnapshot?.people?.find((p) => p.id === auth.userId);
        const grant = await orgGovernance.createGrant({
          scope: body.scope,
          toolName: body.toolName,
          grantedBy: actor?.name || auth.userId || "Teammate",
        });
        return sendJson(res, 200, { ok: true, grant });
      }

      if (
        req.method === "DELETE" &&
        pathname.startsWith("/api/v1/governance/grants/")
      ) {
        await mustBeAdmin(auth.userId, "change what needs approval");
        const grantId = decodeURIComponent(
          pathname.slice("/api/v1/governance/grants/".length),
        );
        const grants = await orgGovernance.revokeGrant(grantId);
        return sendJson(res, 200, { ok: true, grants });
      }

      if (
        req.method === "PUT" &&
        pathname === "/api/v1/governance/brain-sync"
      ) {
        await mustBeAdmin(auth.userId, "choose what goes in the Brain");
        const body = await readJsonBody(req);
        const brainSync = await orgGovernance.setBrainSyncApp(
          body.appId,
          Boolean(body.enabled),
          auth.userId || "system",
        );
        return sendJson(res, 200, { ok: true, brainSync });
      }

      if (req.method === "POST" && pathname === "/api/v1/governance/websites") {
        await mustBeAdmin(auth.userId, "choose what goes in the Brain");
        const body = await readJsonBody(req);
        const brainSync = await orgGovernance.addWebsiteSource({
          url: body.url,
          cadence: body.cadence || "6h",
        });
        return sendJson(res, 200, { ok: true, brainSync });
      }

      if (req.method === "GET" && pathname === "/api/v1/needs-you") {
        const feed = await orgGovernance.listNeedsYou(fullSnapshot);
        return sendJson(res, 200, feed);
      }

      if (req.method === "POST" && pathname === "/api/v1/needs-you") {
        const body = await readJsonBody(req);
        const item = await orgGovernance.createEscalation(body, fullSnapshot);
        return sendJson(res, 200, { ok: true, item });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/needs-you/") &&
        pathname.endsWith("/decide")
      ) {
        const id = decodeURIComponent(
          pathname.slice("/api/v1/needs-you/".length, -"/decide".length),
        );
        /* Whoever it is for decides, or an admin. About money only an admin does:
           people can change who reports to whom on the canvas, and with that who an
           item is for. Anyone signed in used to be able to approve anything. */
        const asked = await orgGovernance.findNeedsYou(id, fullSnapshot);
        if (asked?.financial)
          await mustBeAdmin(auth.userId, "approve payments");
        else if (asked && asked.ownerId !== auth.userId)
          await mustBeAdmin(auth.userId, "decide this for someone else");
        const body = await readJsonBody(req);
        const actor = fullSnapshot?.people?.find((p) => p.id === auth.userId);
        const result = await orgGovernance.decideEscalation({
          id,
          decision: body.decision || "approve",
          trustScope: Boolean(body.trustScope),
          actorId: auth.userId || "system",
          actorName: actor?.name || auth.userId || "Teammate",
          workspace: fullSnapshot,
        });
        return sendJson(res, 200, result);
      }

      if (req.method === "GET" && pathname === "/api/v1/browser-sessions") {
        return sendJson(res, 200, { sessions: browserBroker.listSessions() });
      }

      if (
        req.method === "POST" &&
        pathname === "/api/v1/browser-sessions/attach"
      ) {
        const body = await readJsonBody(req);
        const session = browserBroker.attach(body);
        return sendJson(res, 200, { ok: true, session });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/api/v1/browser-sessions/") &&
        pathname.endsWith("/control")
      ) {
        const pageId = decodeURIComponent(
          pathname.slice(
            "/api/v1/browser-sessions/".length,
            -"/control".length,
          ),
        );
        const body = await readJsonBody(req);
        let session = null;
        if (body.action === "takeover") {
          session = browserBroker.takeover(pageId, auth.userId || "human");
        } else if (body.action === "handback") {
          session = browserBroker.handback(pageId);
        } else if (body.action === "pause") {
          session = browserBroker.setPaused(pageId, true);
        } else if (body.action === "resume") {
          session = browserBroker.setPaused(pageId, false);
        } else if (body.action === "release") {
          browserBroker.release(pageId);
          return sendJson(res, 200, { ok: true, session: null });
        }
        return sendJson(res, 200, { ok: true, session });
      }

      if (req.method === "GET" && pathname === "/api/v1/ai/quotas") {
        const nowMs = Date.now();
        const fiveHoursAgo = new Date(nowMs - 5 * 3600_000).toISOString();
        const weekAgo = new Date(nowMs - 7 * 24 * 3600_000).toISOString();
        const usage5h = await adapter.queryAll(
          `SELECT provider, SUM(input_tokens + output_tokens) AS tokens
           FROM ai_usage_log WHERE created_at >= ? GROUP BY provider`,
          [fiveHoursAgo],
        );
        const usageWeek = await adapter.queryAll(
          `SELECT provider, SUM(input_tokens + output_tokens) AS tokens
           FROM ai_usage_log WHERE created_at >= ? GROUP BY provider`,
          [weekAgo],
        );
        const map5h = new Map(
          usage5h.map((r) => [
            String(r.provider || "").toLowerCase(),
            Number(r.tokens || 0),
          ]),
        );
        const mapWeek = new Map(
          usageWeek.map((r) => [
            String(r.provider || "").toLowerCase(),
            Number(r.tokens || 0),
          ]),
        );
        const caps = {
          anthropic: {
            w5h: 500_000,
            wWeek: 4_000_000,
            label: "Claude subscription",
          },
          openai: {
            w5h: 600_000,
            wWeek: 5_000_000,
            label: "ChatGPT subscription",
          },
          google: {
            w5h: 1_000_000,
            wWeek: 8_000_000,
            label: "Gemini subscription",
          },
        };
        const quotas = Object.fromEntries(
          Object.entries(caps).map(([provider, cap]) => {
            const t5 = map5h.get(provider) || 0;
            const tw = mapWeek.get(provider) || 0;
            return [
              provider,
              {
                provider,
                planLabel: cap.label,
                pct5h: Math.min(100, Math.round((t5 / cap.w5h) * 100)),
                pctWeek: Math.min(100, Math.round((tw / cap.wWeek) * 100)),
                tokens5h: t5,
                tokensWeek: tw,
                resetsInMinutes: 300 - (Math.floor(nowMs / 60_000) % 300),
              },
            ];
          }),
        );
        return sendJson(res, 200, { quotas });
      }

      // ---------- Buzz 1.0 Agent Plugin Architecture & RBAC MCP Server ----------
      if (req.method === "POST" && pathname === "/api/v1/mcp") {
        const rpc = await readJsonBody(req);
        const rpcRes = await mcpCatalog.handleJsonRpc(rpc, {
          userId: auth.userId || "system",
          agentId: req.headers["x-bolster-agent-id"] || "agent",
          fullSnapshot,
        });
        return sendJson(res, 200, rpcRes);
      }

      if (req.method === "GET" && pathname === "/api/v1/agent-plugins") {
        return sendJson(res, 200, {
          plugins: listAgentPlugins(path.resolve(__dirname, "..")),
          mcpEndpoint: `${requestOrigin}/api/v1/mcp`,
          totalMcpTools: mcpCatalog.listAllTools().length,
        });
      }

      if (
        req.method === "GET" &&
        pathname === "/api/v1/agent-plugins/mcp-tools"
      ) {
        const query = url.searchParams.get("q") || "";
        const category = url.searchParams.get("category") || "";
        const limit = Number(url.searchParams.get("limit") || 8);
        const tools =
          query || category
            ? mcpCatalog.discoverTools({ query, category, limit })
            : mcpCatalog.listAllTools();
        return sendJson(res, 200, {
          tools,
          totalCatalogSize: mcpCatalog.listAllTools().length,
        });
      }

      return sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      if (res.headersSent) {
        console.error("[http]", pathname, err.message);
        return res.destroy();
      }
      if (isDatabaseTrouble(err)) {
        console.error("[db]", err.message);
        return sendJson(res, 503, {
          error: "HQ could not reach its database. Try again in a moment.",
        });
      }
      return sendJson(res, err?.statusCode || 400, {
        error: err instanceof Error ? err.message : "Bad request",
      });
    }
  });
  const keepingOpen = keepEventsOpen();
  server.on("close", () => {
    clearInterval(keepingOpen);
    routineEngine.stop();
    modelCatalog.stop();
    void chatReview.stop();
    marketing.scheduler.stop();
    workflows.stop();
    mods.stop();
    products.stop();
  });
  keepIdle(server);
  server.files = files;
  server.chatReview = chatReview;
  server.databases = databases;
  server.workflows = workflows;
  server.marketing = marketing;
  server.mods = mods;
  server.products = products;
  server.modelCatalog = modelCatalog;
  return server;
}

// Start standalone server when executed directly
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  // Something nobody waited for went wrong. It used to end HQ for everyone.
  process.on("unhandledRejection", (err) =>
    console.error("[bolster-hq-server]", err),
  );
  db.init()
    .then(() => {
      const office = createOffice(officeSettings(process.env, PORT));
      void office.listen(HOST);
      const server = createHqServer(db, { office });
      server.listen(PORT, HOST, () => {
        console.log(
          `[bolster-hq-server] listening on http://${HOST}:${PORT} (${db.engineKind}: ${db.engineKind === "postgres" ? "DATABASE_URL" : DB_PATH})`,
        );
      });
      // A deploy ends the old server this way. What was found in a conversation gets
      // its page and its people are told, and pages put what was typed in the last
      // seconds in their history and the brain first. Database scripts stop after the
      // statement they are at, all in the same time, because it can be a long one.
      process.once("SIGTERM", () => {
        void Promise.allSettled([
          server.databases.stop(),
          server.chatReview.stop().then(() => server.files.stop()),
        ]).finally(() => process.exit(0));
      });
    })
    .catch((err) => {
      console.error("[bolster-hq-server] failed to initialize DB:", err);
      process.exit(1);
    });
}
