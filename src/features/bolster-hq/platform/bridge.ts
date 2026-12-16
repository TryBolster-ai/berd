import type {
  ChatMessage,
  DbStats,
  HqChannel,
  HqPerson,
  HqTask,
  NotepadBlock,
  PersistedHqData,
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
  if (
    typeof window !== "undefined" &&
    import.meta.env.DEV &&
    import.meta.env.MODE !== "test" &&
    !isTauriRuntime()
  ) {
    return DEFAULT_DEV_CONTROL_PLANE;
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

export async function apiPostMessage(
  threadKey: string,
  message: ChatMessage,
  configuredUrl?: string,
): Promise<boolean> {
  const res = await fetchControlPlane<{ ok: boolean }>(
    "/api/v1/messages",
    { method: "POST", body: JSON.stringify({ threadKey, message }) },
    configuredUrl,
  );
  return Boolean(res?.ok);
}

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

export function getBlobDownloadUrl(id: string, configuredUrl?: string): string {
  const base = resolveControlPlaneBaseUrl(configuredUrl);
  const cleanId = id.replace(/^brain-blob:\/\//, "");
  return `${base}/api/v1/blobs/${encodeURIComponent(cleanId)}`;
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

export async function invokeBackendAgent(
  agentId: string,
  prompt: string,
  configuredUrl?: string,
): Promise<{
  live: boolean;
  provider: string;
  model: string;
  text: string | null;
  costUsd?: number;
} | null> {
  return fetchControlPlane<{
    live: boolean;
    provider: string;
    model: string;
    text: string | null;
    costUsd?: number;
  }>(
    `/api/v1/agents/${encodeURIComponent(agentId)}/invoke`,
    { method: "POST", body: JSON.stringify({ prompt }) },
    configuredUrl,
  );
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
