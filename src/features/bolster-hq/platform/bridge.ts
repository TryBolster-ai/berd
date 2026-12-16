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
