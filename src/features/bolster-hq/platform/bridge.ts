import type {
  ChatMessage,
  DbStats,
  HqChannel,
  HqPerson,
  HqTask,
  NotepadBlock,
  PersistedHqData,
  ThreadReply,
} from "../types";

export type RuntimePlatform =
  | "tauri-macos"
  | "tauri-desktop"
  | "capacitor-ios"
  | "capacitor-android"
  | "web";

export interface BrainCommitResult {
  repoId: string;
  relPath: string;
  commitHash: string;
  committedAt: string;
}

export interface BrainSearchHit {
  repoId: string;
  relPath: string;
  title: string;
  snippet: string;
  score: number;
}

export interface BrainCommitEntry {
  hash: string;
  author: string;
  date: string;
  message: string;
}

declare global {
  interface Window {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  }
}

export function detectRuntimePlatform(): RuntimePlatform {
  if (typeof window === "undefined") return "web";
  if (window.__TAURI_INTERNALS__) {
    const ua = navigator.userAgent.toLowerCase();
    return ua.includes("mac") ? "tauri-macos" : "tauri-desktop";
  }
  if (window.Capacitor?.isNativePlatform?.()) {
    const plat = window.Capacitor.getPlatform?.();
    if (plat === "ios") return "capacitor-ios";
    if (plat === "android") return "capacitor-android";
  }
  return "web";
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export function isMobilePlatform(): boolean {
  const plat = detectRuntimePlatform();
  return plat === "capacitor-ios" || plat === "capacitor-android";
}

const DEFAULT_DEV_CONTROL_PLANE = "http://127.0.0.1:4152";
const AUTH_TOKEN_STORAGE_KEY = "bolster-hq:auth-token:v1";

export function getStoredAuthToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setStoredAuthToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    else window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage restriction.
  }
}

export function resolveControlPlaneBaseUrl(configuredUrl?: string): string {
  const explicit = (configuredUrl ?? "").trim();
  if (explicit) return explicit.replace(/\/$/, "");
  if (typeof window === "undefined" || import.meta.env.MODE === "test") {
    return "";
  }
  if (import.meta.env.DEV && !isTauriRuntime()) {
    return DEFAULT_DEV_CONTROL_PLANE;
  }
  if (
    detectRuntimePlatform() === "web" &&
    (window.location.protocol === "http:" ||
      window.location.protocol === "https:")
  ) {
    return window.location.origin;
  }
  return "";
}

async function fetchControlPlane<T>(
  path: string,
  init?: RequestInit,
  configuredUrl?: string,
): Promise<T | null> {
  const base = resolveControlPlaneBaseUrl(configuredUrl);
  if (!base) return null;
  const token = getStoredAuthToken();
  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loginBackendSession(
  identifier: string,
  password = "",
  configuredUrl?: string,
): Promise<{
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    handle: string;
    role: string;
  };
} | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    token: string;
    user: {
      id: string;
      name: string;
      email: string;
      handle: string;
      role: string;
    };
  }>(
    "/api/v1/auth/login",
    {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    },
    configuredUrl,
  );
  if (res?.ok && res.token) {
    setStoredAuthToken(res.token);
    return { token: res.token, user: res.user };
  }
  return null;
}

export async function setBackendUserPassword(
  userId: string,
  password: string,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean; token?: string }>(
    "/api/v1/auth/set-password",
    {
      method: "POST",
      body: JSON.stringify({ userId, password }),
    },
    configuredUrl,
  );
  if (res?.ok && res.token) {
    setStoredAuthToken(res.token);
    return true;
  }
  return Boolean(res?.ok);
}

/** "refused" means that trying again cannot help, for example because the channel
    is gone. */
export type PostResult = "sent" | "refused" | "unreachable";

async function postToHq(
  path: string,
  body: unknown,
  configuredUrl?: string,
): Promise<PostResult> {
  // Without a server, as on a single computer, there is nobody else to deliver to.
  if (!resolveControlPlaneBaseUrl(configuredUrl)) return "sent";
  try {
    await callHqServer("POST", path, body, configuredUrl);
    return "sent";
  } catch (err) {
    const status = err instanceof HqServerError ? err.status : 0;
    // Signing in again, or waiting, can fix the last three.
    return status >= 400 && status < 500 && ![401, 408, 429].includes(status)
      ? "refused"
      : "unreachable";
  }
}

export const apiPostMessage = (
  threadKey: string,
  message: ChatMessage,
  configuredUrl?: string,
) => postToHq("/api/v1/messages", { threadKey, message }, configuredUrl);

/** Adds a reply to a message on the server, which passes it on to everyone who may
    see it. Replies used to stay with the sender until others reloaded. */
export const apiPostReply = (
  msgId: string,
  reply: ThreadReply,
  configuredUrl?: string,
) =>
  postToHq(
    `/api/v1/messages/${encodeURIComponent(msgId)}/replies`,
    { reply },
    configuredUrl,
  );

export async function apiPatchMessage(
  msgId: string,
  patch: Partial<ChatMessage>,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    `/api/v1/messages/${encodeURIComponent(msgId)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function apiDeleteMessage(
  msgId: string,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    `/api/v1/messages/${encodeURIComponent(msgId)}`,
    { method: "DELETE" },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function apiUpsertTask(
  task: HqTask,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/tasks",
    { method: "POST", body: JSON.stringify(task) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function apiUpsertChannel(
  channel: HqChannel,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/channels",
    { method: "POST", body: JSON.stringify(channel) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function apiUpsertUser(
  user: HqPerson,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/users",
    { method: "POST", body: JSON.stringify(user) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function apiDeleteUser(
  userId: string,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    `/api/v1/users/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function apiSaveNotepad(
  ownerId: string,
  blocks: NotepadBlock[],
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    `/api/v1/notepad/${encodeURIComponent(ownerId)}`,
    { method: "PUT", body: JSON.stringify({ blocks }) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

async function invokeTauri<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<T>(cmd, args);
  } catch (err) {
    console.warn(`[bolster-hq] Tauri command ${cmd} failed:`, err);
    return null;
  }
}

export async function loadNativeWorkspace(
  configuredUrl?: string,
): Promise<PersistedHqData | null> {
  if (isTauriRuntime()) {
    const raw = await invokeTauri<string | null>("bolster_hq_load_workspace");
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PersistedHqData;
    } catch {
      return null;
    }
  }
  const remote = await fetchControlPlane<{ workspace: PersistedHqData | null }>(
    "/api/v1/workspace",
    { method: "GET" },
    configuredUrl,
  );
  return remote?.workspace ?? null;
}

export async function saveNativeWorkspace(
  snapshot: PersistedHqData,
  configuredUrl?: string,
): Promise<boolean> {
  if (isTauriRuntime()) {
    const res = await invokeTauri<void>("bolster_hq_save_workspace", {
      payload: JSON.stringify(snapshot),
    });
    return res !== null || isTauriRuntime();
  }
  const remote = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/workspace",
    {
      method: "PUT",
      body: JSON.stringify(snapshot),
    },
    configuredUrl ?? snapshot.controlPlaneUrl,
  );
  return Boolean(remote?.ok);
}

export async function commitToNativeBrain(
  params: {
    repoId: string;
    relPath: string;
    title: string;
    content: string;
    author: string;
    commitMessage?: string;
  },
  configuredUrl?: string,
): Promise<BrainCommitResult | null> {
  if (isTauriRuntime()) {
    return invokeTauri<BrainCommitResult>("bolster_hq_brain_remember", {
      request: params,
    });
  }
  return fetchControlPlane<BrainCommitResult>(
    "/api/v1/brain/remember",
    { method: "POST", body: JSON.stringify(params) },
    configuredUrl,
  );
}

export async function searchNativeBrain(
  params: {
    query: string;
    allowedRepoIds: string[];
    limit?: number;
  },
  configuredUrl?: string,
): Promise<BrainSearchHit[] | null> {
  if (isTauriRuntime()) {
    return invokeTauri<BrainSearchHit[]>("bolster_hq_brain_search", {
      request: params,
    });
  }
  const res = await fetchControlPlane<{ hits: BrainSearchHit[] }>(
    "/api/v1/brain/search",
    { method: "POST", body: JSON.stringify(params) },
    configuredUrl,
  );
  return res?.hits ?? null;
}

export async function listNativeBrainCommits(
  repoId: string,
  limit = 12,
  configuredUrl?: string,
): Promise<BrainCommitEntry[] | null> {
  if (isTauriRuntime()) {
    return invokeTauri<BrainCommitEntry[]>("bolster_hq_brain_list_commits", {
      repoId,
      limit,
    });
  }
  const res = await fetchControlPlane<{ commits: BrainCommitEntry[] }>(
    `/api/v1/brain/commits?repoId=${encodeURIComponent(repoId)}&limit=${limit}`,
    { method: "GET" },
    configuredUrl,
  );
  return res?.commits ?? null;
}

export async function fetchDbStats(
  configuredUrl?: string,
): Promise<DbStats | null> {
  return fetchControlPlane<DbStats>(
    "/api/v1/db/stats",
    { method: "GET" },
    configuredUrl,
  );
}

// ---------- Milestone 2: Encrypted Vault, S3 Blobs, Routines, AI Gateway & Ingestion ----------

export interface VaultSecretMetadata {
  handle: string;
  label: string;
  provider: string;
  scope: string;
  injectMode: string;
  headerName: string;
  allowedDomains: string[];
  rotatedAt: string;
  createdBy?: string;
  configured: boolean;
}

export interface VaultAuditEntry {
  id: string;
  handle: string;
  actorId: string;
  action: string;
  targetUrl: string;
  statusCode: number | null;
  detail: string;
  createdAt: string;
}

export interface BlobRecord {
  id: string;
  blobUri: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageBackend: "s3" | "local";
  category: string;
  retentionPolicy: string;
  expiresAt: string | null;
  brainRepoId: string | null;
  channelId: string | null;
  uploadedBy: string;
  createdAt: string;
}

export interface BlobStoreStatus {
  mode: "s3" | "local";
  s3Configured: boolean;
  bucket: string;
  region: string;
  endpoint: string;
  prefix: string;
  localDir: string;
  blobCount: number;
  totalBytes: number;
}

export interface RoutineRunRecord {
  id: string;
  routineId: string;
  routineName: string;
  agentId: string;
  channelId: string;
  triggerSource: string;
  status: string;
  summary: string;
  brainCommit: string | null;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
}

export interface IngestionEventRecord {
  id: string;
  kind: string;
  provider: string;
  title: string;
  blobId: string | null;
  blobUri: string | null;
  brainRepoId: string | null;
  brainPath: string | null;
  channelId: string | null;
  tasksCreated: number;
  status: string;
  createdAt: string;
}

export interface AiUsageSummary {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalUsd: number;
  /** Calls to models whose price HQ does not know, left out of the total. */
  unpricedCalls: number;
  byProvider: Array<{ provider: string; calls: number; usd: number }>;
}

export async function fetchVaultSecrets(
  configuredUrl?: string,
): Promise<VaultSecretMetadata[]> {
  const res = await fetchControlPlane<{ secrets: VaultSecretMetadata[] }>(
    "/api/v1/vault/secrets",
    { method: "GET" },
    configuredUrl,
  );
  return res?.secrets ?? [];
}

export async function saveVaultSecret(
  payload: {
    handle: string;
    label?: string;
    provider: string;
    scope?: string;
    injectMode?: string;
    headerName?: string;
    allowedDomains?: string[];
    secretValue: string;
  },
  configuredUrl?: string,
): Promise<{ ok: boolean; secret?: VaultSecretMetadata; error?: string }> {
  const res = await fetchControlPlane<{
    ok: boolean;
    secret?: VaultSecretMetadata;
    error?: string;
  }>(
    "/api/v1/vault/secrets",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res ?? { ok: false, error: "Backend server unreachable" };
}

export async function deleteVaultSecret(
  handle: string,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    `/api/v1/vault/secrets?handle=${encodeURIComponent(handle)}`,
    { method: "DELETE" },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function fetchVaultAudit(
  configuredUrl?: string,
): Promise<VaultAuditEntry[]> {
  const res = await fetchControlPlane<{ entries: VaultAuditEntry[] }>(
    "/api/v1/vault/audit?limit=30",
    { method: "GET" },
    configuredUrl,
  );
  return res?.entries ?? [];
}

export async function fetchBlobStatus(
  configuredUrl?: string,
): Promise<BlobStoreStatus | null> {
  return fetchControlPlane<BlobStoreStatus>(
    "/api/v1/blobs/status",
    { method: "GET" },
    configuredUrl,
  );
}

export async function updateS3Config(
  payload: {
    bucket: string;
    region: string;
    endpoint: string;
    prefix: string;
  },
  configuredUrl?: string,
): Promise<BlobStoreStatus | null> {
  return fetchControlPlane<BlobStoreStatus>(
    "/api/v1/blobs/config",
    { method: "PUT", body: JSON.stringify(payload) },
    configuredUrl,
  );
}

export async function fetchBlobs(
  configuredUrl?: string,
): Promise<BlobRecord[]> {
  const res = await fetchControlPlane<{ blobs: BlobRecord[] }>(
    "/api/v1/blobs",
    { method: "GET" },
    configuredUrl,
  );
  return res?.blobs ?? [];
}

export async function uploadBlob(
  payload: {
    filename: string;
    contentText?: string;
    contentBase64?: string;
    mimeType?: string;
    category?: string;
    retentionPolicy?: string;
    brainRepoId?: string;
    channelId?: string;
  },
  configuredUrl?: string,
): Promise<BlobRecord | null> {
  const res = await fetchControlPlane<{ ok: boolean; blob?: BlobRecord }>(
    "/api/v1/blobs",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.blob ?? null;
}

export async function deleteBlob(
  id: string,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    `/api/v1/blobs/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function sweepExpiredBlobs(
  configuredUrl?: string,
): Promise<{ deleted: number; checkedAt: string } | null> {
  return fetchControlPlane<{ deleted: number; checkedAt: string }>(
    "/api/v1/blobs/sweep",
    { method: "POST" },
    configuredUrl,
  );
}

/* Types a browser may open on its own. Anything else could be a web page in
   disguise, and it would run with the viewer's access to HQ. */
const SAFE_TO_OPEN =
  /^(image\/(png|jpe?g|gif|webp|avif)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/;

/** Fetches a stored file with the session token, because the server refuses
    signed-out downloads and a plain link sends none. */
export async function downloadBlob(
  id: string,
  configuredUrl?: string,
): Promise<Blob> {
  const base = resolveControlPlaneBaseUrl(configuredUrl);
  const token = getStoredAuthToken();
  const res = await fetch(
    `${base}/api/v1/blobs/${encodeURIComponent(id.replace(/^brain-blob:\/\//, ""))}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  );
  if (!res.ok) throw new Error("This file is not available");
  const data = await res.blob();
  const type = data.type.split(";")[0];
  return data.slice(
    0,
    data.size,
    SAFE_TO_OPEN.test(type)
      ? type
      : type.startsWith("text/") || type === "message/rfc822"
        ? "text/plain;charset=utf-8"
        : "application/octet-stream",
  );
}

/** Opens a stored file in a new tab. */
export async function openBlob(
  id: string,
  configuredUrl?: string,
): Promise<boolean> {
  // Opened before the download starts, or browsers block it as a pop-up.
  const tab = window.open("", "_blank");
  try {
    const url = URL.createObjectURL(await downloadBlob(id, configuredUrl));
    if (!tab) throw new Error("unavailable");
    tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    tab?.close();
    return false;
  }
}

export async function fetchRoutineRuns(
  configuredUrl?: string,
): Promise<RoutineRunRecord[]> {
  const res = await fetchControlPlane<{ runs: RoutineRunRecord[] }>(
    "/api/v1/routines/runs?limit=25",
    { method: "GET" },
    configuredUrl,
  );
  return res?.runs ?? [];
}

export async function triggerRoutineRun(
  routineId: string,
  configuredUrl?: string,
): Promise<RoutineRunRecord | null> {
  const res = await fetchControlPlane<{ ok: boolean; run?: RoutineRunRecord }>(
    `/api/v1/routines/${encodeURIComponent(routineId)}/run`,
    { method: "POST" },
    configuredUrl,
  );
  return res?.run ?? null;
}

export async function fetchAiUsage(
  configuredUrl?: string,
): Promise<AiUsageSummary | null> {
  return fetchControlPlane<AiUsageSummary>(
    "/api/v1/ai/usage",
    { method: "GET" },
    configuredUrl,
  );
}

export interface AgentStreamResult {
  live: boolean;
  provider: string;
  model: string;
  text: string | null;
  costUsd?: number;
  toolTrace?: {
    brainCommits?: Array<{ relPath: string; commitHash: string }>;
    delegatedCalls?: Array<{
      targetAgentId: string;
      blocked?: boolean;
      error?: string;
      text?: string | null;
    }>;
  };
}

export async function invokeBackendAgent(
  agentId: string,
  prompt: string,
  configuredUrl?: string,
): Promise<AgentStreamResult | null> {
  return fetchControlPlane<AgentStreamResult>(
    `/api/v1/agents/${encodeURIComponent(agentId)}/invoke`,
    { method: "POST", body: JSON.stringify({ prompt }) },
    configuredUrl,
  );
}

export async function streamBackendAgent(
  agentId: string,
  prompt: string,
  callbacks?: {
    onDelta?: (chunk: string, accumulated: string) => void;
    onTool?: (event: {
      kind: "brain_commit" | "agent_call";
      [k: string]: unknown;
    }) => void;
  },
  configuredUrl?: string,
): Promise<AgentStreamResult | null> {
  const base = resolveControlPlaneBaseUrl(configuredUrl);
  if (!base) return null;
  const token = getStoredAuthToken();
  try {
    const res = await fetch(
      `${base}/api/v1/agents/${encodeURIComponent(agentId)}/stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ prompt }),
      },
    );
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = "message";
    let accumulated = "";
    let finalResult: AgentStreamResult | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) {
          currentEvent = "message";
          continue;
        }
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (!line.startsWith("data:")) continue;
        try {
          const data = JSON.parse(line.slice(5).trim());
          if (currentEvent === "delta" && typeof data.text === "string") {
            accumulated += data.text;
            callbacks?.onDelta?.(data.text, accumulated);
          } else if (currentEvent === "tool") {
            callbacks?.onTool?.(data);
          } else if (currentEvent === "done") {
            finalResult = data as AgentStreamResult;
          }
        } catch {
          // Ignore malformed SSE chunk
        }
      }
    }
    return finalResult;
  } catch {
    return null;
  }
}

export async function fetchIngestionEvents(
  configuredUrl?: string,
): Promise<IngestionEventRecord[]> {
  const res = await fetchControlPlane<{ events: IngestionEventRecord[] }>(
    "/api/v1/ingest/events?limit=30",
    { method: "GET" },
    configuredUrl,
  );
  return res?.events ?? [];
}

export async function ingestMeetingApi(
  payload: {
    provider: string;
    title: string;
    transcript: string;
    channelId: string;
    retentionPolicy?: string;
  },
  configuredUrl?: string,
): Promise<{
  ok: boolean;
  blob?: BlobRecord;
  brainPath?: string;
  commit?: string;
  tasksCreated?: Array<{ id: string; title: string }>;
} | null> {
  return fetchControlPlane(
    "/api/v1/ingest/meeting",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
}

export async function ingestEmailApi(
  payload: {
    provider: string;
    from: string;
    to?: string;
    subject: string;
    body: string;
    channelId?: string;
    autoCreateTasks?: boolean;
    retentionPolicy?: string;
  },
  configuredUrl?: string,
): Promise<{
  ok: boolean;
  blob?: BlobRecord;
  brainPath?: string;
  commit?: string;
  tasksCreated?: Array<{ id: string; title: string }>;
} | null> {
  return fetchControlPlane(
    "/api/v1/ingest/email",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
}

export async function syncGitRepoApi(
  payload: { repoId: string; remoteUrl?: string; vaultHandle?: string },
  configuredUrl?: string,
): Promise<{
  synced: boolean;
  branch: string;
  commits: Array<{
    hash: string;
    author: string;
    when: string;
    message: string;
  }>;
  mode: string;
} | null> {
  return fetchControlPlane(
    "/api/v1/git/sync",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
}

// ---------- Milestone 3: Git-Backed Artifact Repos, Worktrees, Browser QA & Design Canvas ----------

export interface ArtifactCommentRecord {
  id: string;
  artifactId: string;
  authorId: string;
  authorName: string;
  body: string;
  xPct: number | null;
  yPct: number | null;
  resolved: boolean;
  createdAt: string;
}

export interface ArtifactRepoRecord {
  id: string;
  slug: string;
  name: string;
  kind: string;
  channelId: string;
  repoDir: string;
  entryFile: string;
  codeHtml: string;
  description: string;
  createdBy: string;
  commits: Array<{
    hash: string;
    author: string;
    date: string;
    message: string;
  }>;
  comments: ArtifactCommentRecord[];
  updatedAt: string;
  createdAt: string;
}

export interface GitWorktreeEntry {
  path: string;
  head?: string;
  branch?: string;
}

export interface BrowserQaCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface BrowserQaRunRecord {
  id: string;
  targetUrl: string;
  channelId: string | null;
  agentId: string;
  status: "pass" | "warn" | "fail";
  httpStatus: number | null;
  title: string;
  consoleErrors: string[];
  checks: BrowserQaCheck[];
  screenshotBlobId: string | null;
  durationMs: number;
  createdAt: string;
}

export interface DesignFrameRecord {
  id: string;
  channelId: string;
  mode: "product" | "marketing";
  name: string;
  width: number;
  height: number;
  codeHtml: string;
  approved: boolean;
  approvedBy: string | null;
  updatedAt: string;
  createdAt: string;
}

export async function fetchArtifactRepos(
  configuredUrl?: string,
): Promise<ArtifactRepoRecord[]> {
  const res = await fetchControlPlane<{ artifacts: ArtifactRepoRecord[] }>(
    "/api/v1/artifacts",
    { method: "GET" },
    configuredUrl,
  );
  return res?.artifacts ?? [];
}

export async function createArtifactRepoApi(
  payload: {
    name: string;
    kind?: string;
    channelId?: string;
    description?: string;
    codeHtml?: string;
  },
  configuredUrl?: string,
): Promise<ArtifactRepoRecord | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    artifact?: ArtifactRepoRecord;
  }>(
    "/api/v1/artifacts",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.artifact ?? null;
}

export async function updateArtifactRepoApi(
  id: string,
  payload: { codeHtml: string; commitMessage?: string },
  configuredUrl?: string,
): Promise<ArtifactRepoRecord | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    artifact?: ArtifactRepoRecord;
  }>(
    `/api/v1/artifacts/${encodeURIComponent(id)}`,
    { method: "PUT", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.artifact ?? null;
}

export async function addArtifactCommentApi(
  artifactId: string,
  body: string,
  configuredUrl?: string,
): Promise<ArtifactCommentRecord | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    comment?: ArtifactCommentRecord;
  }>(
    `/api/v1/artifacts/${encodeURIComponent(artifactId)}/comments`,
    { method: "POST", body: JSON.stringify({ body }) },
    configuredUrl,
  );
  return res?.comment ?? null;
}

export async function toggleArtifactCommentResolvedApi(
  commentId: string,
  resolved: boolean,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    `/api/v1/artifacts/comments/${encodeURIComponent(commentId)}`,
    { method: "PATCH", body: JSON.stringify({ resolved }) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function fetchGitWorktrees(
  configuredUrl?: string,
): Promise<GitWorktreeEntry[]> {
  const res = await fetchControlPlane<{ worktrees: GitWorktreeEntry[] }>(
    "/api/v1/git/worktrees",
    { method: "GET" },
    configuredUrl,
  );
  return res?.worktrees ?? [];
}

export async function fetchBrowserQaRuns(
  configuredUrl?: string,
): Promise<BrowserQaRunRecord[]> {
  const res = await fetchControlPlane<{ runs: BrowserQaRunRecord[] }>(
    "/api/v1/browser/runs?limit=15",
    { method: "GET" },
    configuredUrl,
  );
  return res?.runs ?? [];
}

export async function runBrowserQaAuditApi(
  payload: {
    targetUrl: string;
    channelId?: string | null;
    agentId?: string;
    postToChannel?: boolean;
  },
  configuredUrl?: string,
): Promise<BrowserQaRunRecord | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    run?: BrowserQaRunRecord;
  }>(
    "/api/v1/browser/qa",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.run ?? null;
}

export async function fetchDesignFrames(
  mode?: "product" | "marketing",
  configuredUrl?: string,
): Promise<DesignFrameRecord[]> {
  const query = mode ? `?mode=${encodeURIComponent(mode)}` : "";
  const res = await fetchControlPlane<{ frames: DesignFrameRecord[] }>(
    `/api/v1/design/frames${query}`,
    { method: "GET" },
    configuredUrl,
  );
  return res?.frames ?? [];
}

export async function createDesignFrameApi(
  payload: {
    name: string;
    mode: "product" | "marketing";
    channelId?: string;
    width?: number;
    height?: number;
  },
  configuredUrl?: string,
): Promise<DesignFrameRecord | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    frame?: DesignFrameRecord;
  }>(
    "/api/v1/design/frames",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.frame ?? null;
}

export async function updateDesignFrameApi(
  id: string,
  payload: { codeHtml?: string; name?: string },
  configuredUrl?: string,
): Promise<DesignFrameRecord | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    frame?: DesignFrameRecord;
  }>(
    `/api/v1/design/frames/${encodeURIComponent(id)}`,
    { method: "PUT", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.frame ?? null;
}

export async function approveDesignFrameApi(
  id: string,
  configuredUrl?: string,
): Promise<DesignFrameRecord | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    frame?: DesignFrameRecord;
  }>(
    `/api/v1/design/frames/${encodeURIComponent(id)}/approve`,
    { method: "POST" },
    configuredUrl,
  );
  return res?.frame ?? null;
}

export async function handoffDesignFrameApi(
  id: string,
  channelId?: string,
  configuredUrl?: string,
): Promise<{
  ok: boolean;
  commit?: string;
  brainPath?: string;
  task?: { id: string; title: string };
} | null> {
  return fetchControlPlane(
    `/api/v1/design/frames/${encodeURIComponent(id)}/handoff`,
    { method: "POST", body: JSON.stringify({ channelId }) },
    configuredUrl,
  );
}

// ---------- Milestone 4: Real-Time Presence, Peer agent_call & Canonical Brand Tokens ----------

export interface BrandPaletteToken {
  name: string;
  role: string;
  hex: string;
}

export interface BrandTokens {
  brandName: string;
  tagline: string;
  palette: BrandPaletteToken[];
  typography: {
    headingFont: string;
    bodyFont: string;
    monoFont: string;
  };
  voiceRules: string;
  logoBlobUri: string;
  updatedAt: string;
  lastCommit: string;
}

export async function fetchBrandTokensApi(
  configuredUrl?: string,
): Promise<BrandTokens | null> {
  const res = await fetchControlPlane<{ tokens: BrandTokens }>(
    "/api/v1/brand/tokens",
    { method: "GET" },
    configuredUrl,
  );
  return res?.tokens ?? null;
}

export async function saveBrandTokensApi(
  patch: Partial<BrandTokens>,
  configuredUrl?: string,
): Promise<BrandTokens | null> {
  const res = await fetchControlPlane<{ ok: boolean; tokens?: BrandTokens }>(
    "/api/v1/brand/tokens",
    { method: "PUT", body: JSON.stringify(patch) },
    configuredUrl,
  );
  return res?.tokens ?? null;
}

export async function syncDollPositionApi(
  kind: "person" | "agent" | "widget",
  id: string,
  x: number,
  y: number,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/presence/move",
    { method: "POST", body: JSON.stringify({ kind, id, x, y }) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function sendPresenceHeartbeatApi(
  payload: {
    userId?: string;
    activity?: string;
    channelId?: string;
    online?: boolean;
  },
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/presence/heartbeat",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function sendTypingIndicatorApi(
  threadKey: string,
  isTyping: boolean,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/presence/typing",
    { method: "POST", body: JSON.stringify({ threadKey, isTyping }) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

export async function callPeerAgentApi(
  payload: {
    callerAgentId: string;
    targetAgentId: string;
    prompt: string;
  },
  configuredUrl?: string,
): Promise<{
  ok: boolean;
  live?: boolean;
  text?: string | null;
  agentId?: string;
  callerAgentId?: string;
  toolTrace?: {
    brainCommits?: Array<{ relPath: string; commitHash: string }>;
    delegatedCalls?: Array<{
      targetAgentId: string;
      blocked?: boolean;
      error?: string;
      text?: string | null;
    }>;
  };
} | null> {
  return fetchControlPlane(
    "/api/v1/agents/call",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
}

// ---------- Google Workspace SSO (`@bolsterbuilt.com`) ----------

export interface GoogleSsoConfig {
  configured: boolean;
  clientId: string;
  hasClientSecret: boolean;
  allowedDomains: string[];
  autoProvision: boolean;
  requireDomainMatch: boolean;
  redirectUri: string;
  publicBaseUrl: string;
}

export async function fetchGoogleSsoConfigApi(
  configuredUrl?: string,
): Promise<GoogleSsoConfig | null> {
  return fetchControlPlane<GoogleSsoConfig>(
    "/api/v1/auth/google/config",
    { method: "GET" },
    configuredUrl,
  );
}

export async function saveGoogleSsoConfigApi(
  payload: {
    clientId?: string;
    clientSecret?: string;
    allowedDomains?: string[];
    autoProvision?: boolean;
    requireDomainMatch?: boolean;
    redirectUri?: string;
    publicBaseUrl?: string;
  },
  configuredUrl?: string,
): Promise<GoogleSsoConfig | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    config?: GoogleSsoConfig;
  }>(
    "/api/v1/auth/google/config",
    { method: "PUT", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.config ?? null;
}

export function getGoogleSsoStartUrl(configuredUrl?: string): string {
  const base = resolveControlPlaneBaseUrl(configuredUrl);
  if (!base) return "";
  const returnTo =
    typeof window !== "undefined" ? window.location.origin : base;
  return `${base}/api/v1/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`;
}

// ---------- oi-kit StateMachine, Sub-Agents & Approval Workflows ----------

export interface OiKitStepEntry {
  op: string;
  outcome: string;
  detail: string;
  at: string;
}

export interface OiKitApprovalRecord {
  id: string;
  sessionId: string;
  toolCallId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  reason: string;
  status: "pending" | "approved" | "denied";
  decidedBy: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface OiKitWorkflowSession {
  id: string;
  parentSessionId: string | null;
  rootAgentId: string;
  userId: string;
  channelId: string | null;
  goal: string;
  status: "running" | "waiting_approval" | "completed" | "failed" | "cancelled";
  maxTurns: number;
  turnsUsed: number;
  requireApprovals: boolean;
  summary: string;
  error: string | null;
  steps: OiKitStepEntry[];
  subagentSessionIds: string[];
  toolCallsExecuted: Array<{
    id: string;
    name: string;
    status: string;
    output: string;
    targetAgentId?: string;
    childSessionId?: string;
  }>;
  approvals: OiKitApprovalRecord[];
  createdAt: string;
  updatedAt: string;
}

export async function fetchOiKitWorkflowsApi(
  configuredUrl?: string,
): Promise<OiKitWorkflowSession[]> {
  const res = await fetchControlPlane<{ workflows: OiKitWorkflowSession[] }>(
    "/api/v1/oikit/workflows?limit=25",
    { method: "GET" },
    configuredUrl,
  );
  return res?.workflows ?? [];
}

export async function startOiKitWorkflowApi(
  payload: {
    agentId: string;
    goal: string;
    channelId?: string | null;
    maxTurns?: number;
    requireApprovals?: boolean;
    subagents?: Array<string | { agentId: string; goal?: string }>;
    proposedTools?: Array<{
      name: string;
      arguments?: Record<string, unknown>;
    }>;
    postToChannel?: boolean;
  },
  configuredUrl?: string,
): Promise<OiKitWorkflowSession | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    workflow?: OiKitWorkflowSession;
  }>(
    "/api/v1/oikit/workflows",
    { method: "POST", body: JSON.stringify(payload) },
    configuredUrl,
  );
  return res?.workflow ?? null;
}

export async function decideOiKitApprovalApi(
  sessionId: string,
  approvalId: string,
  decision: "approve" | "deny",
  note = "",
  configuredUrl?: string,
): Promise<OiKitWorkflowSession | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    workflow?: OiKitWorkflowSession;
  }>(
    `/api/v1/oikit/workflows/${encodeURIComponent(sessionId)}/approve`,
    { method: "POST", body: JSON.stringify({ approvalId, decision, note }) },
    configuredUrl,
  );
  return res?.workflow ?? null;
}

export async function cancelOiKitWorkflowApi(
  sessionId: string,
  configuredUrl?: string,
): Promise<OiKitWorkflowSession | null> {
  const res = await fetchControlPlane<{
    ok: boolean;
    workflow?: OiKitWorkflowSession;
  }>(
    `/api/v1/oikit/workflows/${encodeURIComponent(sessionId)}/cancel`,
    { method: "POST" },
    configuredUrl,
  );
  return res?.workflow ?? null;
}

// ---------- Buzz 1.0 Agent Plugin Architecture, Progressive MCP Tools & Mid-Turn Steering ----------

export interface AgentPluginInfo {
  id: string;
  name: string;
  transport: string;
  bundled: boolean;
  isDefault: boolean;
  modelAgnostic: boolean;
  available: boolean;
  binaryPath: string | null;
  description: string;
  capabilities: {
    systemPromptOverride: boolean;
    midTurnSteering: boolean;
    progressiveTools: boolean;
    tagLookup: boolean;
    mcpNative: boolean;
  };
}

export interface McpToolInfo {
  name: string;
  category: string;
  alwaysLoaded?: boolean;
  description: string;
}

export interface AgentPluginSessionRecord {
  id: string;
  pluginId: string;
  agentId: string;
  userId: string;
  threadKey: string | null;
  status: string;
  tags: Record<string, string>;
  activeTurn: boolean;
  updatedAt: string;
}

export async function fetchAgentPluginsApi(configuredUrl?: string): Promise<{
  plugins: AgentPluginInfo[];
  mcpEndpoint: string;
  totalMcpTools: number;
} | null> {
  return fetchControlPlane(
    "/api/v1/agent-plugins",
    { method: "GET" },
    configuredUrl,
  );
}

export async function discoverMcpToolsApi(
  query = "",
  category = "",
  configuredUrl?: string,
): Promise<{ tools: McpToolInfo[]; totalCatalogSize: number } | null> {
  const qs = new URLSearchParams();
  if (query.trim()) qs.set("q", query.trim());
  if (category.trim()) qs.set("category", category.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return fetchControlPlane(
    `/api/v1/agent-plugins/mcp-tools${suffix}`,
    { method: "GET" },
    configuredUrl,
  );
}

export async function lookupTaggedSessionsApi(
  tags: Record<string, string>,
  configuredUrl?: string,
): Promise<AgentPluginSessionRecord[]> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(tags)) {
    if (k && v) qs.append("tag", `${k}:${v}`);
  }
  const res = await fetchControlPlane<{ sessions: AgentPluginSessionRecord[] }>(
    `/api/v1/agent-plugins/sessions?${qs.toString()}`,
    { method: "GET" },
    configuredUrl,
  );
  return res?.sessions ?? [];
}

export async function steerPluginSessionApi(
  sessionId: string,
  text: string,
  configuredUrl?: string,
): Promise<{
  ok: boolean;
  sessionId?: string;
  liveInjected?: boolean;
} | null> {
  return fetchControlPlane(
    `/api/v1/agent-plugins/sessions/${encodeURIComponent(sessionId)}/steer`,
    { method: "POST", body: JSON.stringify({ text }) },
    configuredUrl,
  );
}

export async function streamPluginTurnApi(
  payload: {
    agentId: string;
    threadKey: string;
    prompt: string;
    pluginId?: string;
    systemPromptOverride?: string;
    tags?: Record<string, string>;
  },
  callbacks?: {
    onStart?: (info: {
      sessionId: string;
      pluginId: string;
      agentId: string;
      discoveredTools?: Array<{ name: string; category: string }>;
    }) => void;
    onDelta?: (chunk: string, accumulated: string) => void;
    onSteered?: (steer: { text: string; actorId: string }) => void;
  },
  configuredUrl?: string,
): Promise<
  | (AgentStreamResult & {
      sessionId?: string;
      pluginId?: string;
      discoveredTools?: string[];
    })
  | null
> {
  const base = resolveControlPlaneBaseUrl(configuredUrl);
  if (!base) return null;
  const token = getStoredAuthToken();
  try {
    const res = await fetch(`${base}/api/v1/agent-plugins/turn/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = "message";
    let accumulated = "";
    let finalResult:
      | (AgentStreamResult & {
          sessionId?: string;
          pluginId?: string;
          discoveredTools?: string[];
        })
      | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) {
          currentEvent = "message";
          continue;
        }
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (!line.startsWith("data:")) continue;
        try {
          const data = JSON.parse(line.slice(5).trim());
          if (currentEvent === "start" && data.sessionId) {
            callbacks?.onStart?.(data);
          } else if (
            currentEvent === "delta" &&
            typeof data.text === "string"
          ) {
            accumulated += data.text;
            callbacks?.onDelta?.(data.text, accumulated);
          } else if (currentEvent === "steered" && data.steer) {
            callbacks?.onSteered?.(data.steer);
          } else if (currentEvent === "done") {
            finalResult = data;
          }
        } catch {
          // Ignore malformed chunk
        }
      }
    }
    return finalResult;
  } catch {
    return null;
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      return;
    } catch {
      // Fallback below
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      const { writeText } = await import(
        "@tauri-apps/plugin-clipboard-manager"
      );
      await writeText(text);
      return true;
    } catch {
      // Fallback to navigator clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Records one offline change with the server, signed in like any other call. */
export async function syncOutboxMutationApi(
  mutation: unknown,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/sync",
    { method: "POST", body: JSON.stringify(mutation) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

/** The server answered, and refused. */
class HqServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Calls the HQ server and throws its message on failure, for screens that show
    people what went wrong. The older helpers here return null instead. */
export async function callHqServer<T>(
  method: string,
  path: string,
  body?: unknown,
  configuredUrl?: string,
): Promise<T> {
  const base = resolveControlPlaneBaseUrl(configuredUrl);
  if (!base) throw new Error("This needs a connection to the HQ server");
  const token = getStoredAuthToken();
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("The HQ server could not be reached");
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!res.ok || !data)
    throw new HqServerError(
      data?.error || "The HQ server could not do that",
      res.status,
    );
  return data;
}
