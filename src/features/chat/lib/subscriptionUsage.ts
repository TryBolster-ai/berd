import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getStoredAuthToken,
  isTauriRuntime,
  resolveControlPlaneBaseUrl,
} from "@/features/bolster-hq/platform/bridge";

export interface SubscriptionUsageBucket {
  id: string;
  label: string;
  window: string;
  remainingPercent: number;
  resetsAt: string | null;
}

export interface SubscriptionUsageGroup {
  name: string;
  modelHint?: string | null;
  buckets: SubscriptionUsageBucket[];
}

export interface SubscriptionUsageSnapshot {
  provider: string;
  planLabel?: string | null;
  groups: SubscriptionUsageGroup[];
  fetchedAtMs: number;
}

interface VaultProviderUsageEntry {
  connected: boolean;
  isSubscription: boolean;
  usage: SubscriptionUsageSnapshot | null;
}

interface VaultSubscriptionsUsageResponse {
  providers: Record<string, VaultProviderUsageEntry>;
}

const CACHE_TTL_MS = 45_000;
const localCache = new Map<
  string,
  { snapshot: SubscriptionUsageSnapshot | null; fetchedAt: number }
>();
let vaultCache: {
  data: Record<string, VaultProviderUsageEntry>;
  fetchedAt: number;
} | null = null;

export type CanonicalLocalSubscriptionProvider =
  | "antigravity"
  | "claude-acp"
  | "codex-acp"
  | "cursor-agent";

const LOCAL_SUBSCRIPTION_PROVIDER_ALIASES: Record<
  string,
  CanonicalLocalSubscriptionProvider
> = {
  antigravity: "antigravity",
  "antigravity-acp": "antigravity",
  "ai-agent-antigravity": "antigravity",
  agy: "antigravity",
  neon: "antigravity",
  "claude-acp": "claude-acp",
  claude: "claude-acp",
  "claude-code": "claude-acp",
  claude_code: "claude-acp",
  "ai-agent-claude": "claude-acp",
  "codex-acp": "codex-acp",
  codex: "codex-acp",
  "codex-cli": "codex-acp",
  codex_cli: "codex-acp",
  "ai-agent-codex": "codex-acp",
  "cursor-agent": "cursor-agent",
  "cursor-acp": "cursor-agent",
  cursor: "cursor-agent",
  "ai-agent-cursor": "cursor-agent",
};

export function normalizeLocalSubscriptionProvider(
  providerId: string | null | undefined,
  fallbackProviderId?: string | null,
): CanonicalLocalSubscriptionProvider | null {
  for (const candidate of [providerId, fallbackProviderId]) {
    const key = candidate?.trim().toLowerCase();
    if (key && key in LOCAL_SUBSCRIPTION_PROVIDER_ALIASES) {
      return LOCAL_SUBSCRIPTION_PROVIDER_ALIASES[key];
    }
  }
  return null;
}

export function isLocalSubscriptionProvider(
  providerId: string | null | undefined,
  fallbackProviderId?: string | null,
): boolean {
  return (
    normalizeLocalSubscriptionProvider(providerId, fallbackProviderId) !== null
  );
}

export function inferVaultProviderFromModel(
  modelId: string | null | undefined,
): "anthropic" | "openai" | "google" | null {
  const lower = (modelId ?? "").trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes("claude")) return "anthropic";
  if (lower.includes("gemini")) return "google";
  if (
    lower.includes("gpt") ||
    lower.includes("codex") ||
    /^o[134](-|$)/.test(lower)
  ) {
    return "openai";
  }
  return null;
}

export function formatResetCountdown(
  resetsAt: string | null | undefined,
  nowMs = Date.now(),
): string | null {
  if (!resetsAt) return null;
  const targetMs = Date.parse(resetsAt);
  if (!Number.isFinite(targetMs)) return null;
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diffSec < 60) return "<1m";
  const days = Math.floor(diffSec / 86_400);
  const hours = Math.floor((diffSec % 86_400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

export function selectActiveUsageGroup(
  snapshot: SubscriptionUsageSnapshot | null,
  modelId: string | null | undefined,
): SubscriptionUsageGroup | null {
  if (!snapshot || snapshot.groups.length === 0) return null;
  if (snapshot.groups.length === 1) return snapshot.groups[0];

  const lower = (modelId ?? "").toLowerCase();
  const isThirdPartyOnAgy =
    lower.includes("claude") ||
    lower.includes("gpt") ||
    lower.includes("sonnet") ||
    lower.includes("opus");
  if (isThirdPartyOnAgy) {
    const hit = snapshot.groups.find((g) => g.modelHint === "third-party");
    if (hit) return hit;
  }
  const geminiHit = snapshot.groups.find((g) => g.modelHint === "gemini");
  return geminiHit ?? snapshot.groups[0];
}

export function selectPrimaryRemainingPercent(
  snapshot: SubscriptionUsageSnapshot | null,
  modelId: string | null | undefined,
): number | null {
  const group = selectActiveUsageGroup(snapshot, modelId);
  if (!group || group.buckets.length === 0) return null;
  return group.buckets.reduce(
    (min, b) => Math.min(min, b.remainingPercent),
    100,
  );
}

async function fetchLocalUsage(
  providerId: string,
  force = false,
): Promise<SubscriptionUsageSnapshot | null> {
  if (!isTauriRuntime() || providerId === "cursor-agent") return null;
  const cached = localCache.get(providerId);
  if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.snapshot;
  }
  try {
    const snapshot = await invoke<SubscriptionUsageSnapshot | null>(
      "hq_get_local_subscription_usage",
      { provider: providerId },
    );
    localCache.set(providerId, {
      snapshot: snapshot ?? null,
      fetchedAt: Date.now(),
    });
    return snapshot ?? null;
  } catch {
    return cached?.snapshot ?? null;
  }
}

async function fetchVaultUsage(
  force = false,
): Promise<Record<string, VaultProviderUsageEntry> | null> {
  if (
    !force &&
    vaultCache &&
    Date.now() - vaultCache.fetchedAt < CACHE_TTL_MS
  ) {
    return vaultCache.data;
  }
  const token = getStoredAuthToken();
  const baseUrl = resolveControlPlaneBaseUrl();
  if (!token || !baseUrl) return null;
  try {
    const res = await fetch(`${baseUrl}/api/v1/ai/coding/subscriptions/usage`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return vaultCache?.data ?? null;
    const json = (await res.json()) as VaultSubscriptionsUsageResponse;
    const providers = json?.providers ?? {};
    vaultCache = { data: providers, fetchedAt: Date.now() };
    return providers;
  } catch {
    return vaultCache?.data ?? null;
  }
}

export function useSubscriptionUsage({
  selectedProvider,
  fallbackProvider,
  currentModelId,
  isStreaming = false,
}: {
  selectedProvider?: string | null;
  fallbackProvider?: string | null;
  currentModelId?: string | null;
  isStreaming?: boolean;
}) {
  const canonicalLocalProvider = normalizeLocalSubscriptionProvider(
    selectedProvider,
    fallbackProvider,
  );
  const isLocalSub = canonicalLocalProvider !== null;
  const isBolsterHq =
    !isLocalSub &&
    (selectedProvider === "bolster-hq" || fallbackProvider === "bolster-hq");
  const vaultProvider = useMemo(
    () => (isBolsterHq ? inferVaultProviderFromModel(currentModelId) : null),
    [currentModelId, isBolsterHq],
  );

  const [usage, setUsage] = useState<SubscriptionUsageSnapshot | null>(() => {
    if (canonicalLocalProvider) {
      return localCache.get(canonicalLocalProvider)?.snapshot ?? null;
    }
    if (isBolsterHq && vaultProvider && vaultCache) {
      return vaultCache.data[vaultProvider]?.usage ?? null;
    }
    return null;
  });
  const [vaultIsSub, setVaultIsSub] = useState<boolean>(() => {
    if (isBolsterHq && vaultProvider && vaultCache) {
      return Boolean(vaultCache.data[vaultProvider]?.isSubscription);
    }
    return false;
  });
  const [loading, setLoading] = useState(false);
  const wasStreamingRef = useRef(isStreaming);

  const load = useCallback(
    async (force = false) => {
      if (canonicalLocalProvider) {
        setLoading(true);
        try {
          const next = await fetchLocalUsage(canonicalLocalProvider, force);
          setUsage(next);
        } finally {
          setLoading(false);
        }
        return;
      }
      if (isBolsterHq) {
        setLoading(true);
        try {
          const map = await fetchVaultUsage(force);
          const targetKey =
            vaultProvider ??
            (["anthropic", "openai", "google"].find(
              (k) => map?.[k]?.isSubscription,
            ) as "anthropic" | "openai" | "google" | undefined) ??
            null;
          const entry = targetKey && map ? map[targetKey] : null;
          setVaultIsSub(Boolean(entry?.isSubscription));
          setUsage(entry?.isSubscription ? (entry.usage ?? null) : null);
        } finally {
          setLoading(false);
        }
        return;
      }
      setVaultIsSub(false);
      setUsage(null);
    },
    [canonicalLocalProvider, isBolsterHq, vaultProvider],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Refresh live quota right after an assistant turn finishes streaming.
  useEffect(() => {
    if (wasStreamingRef.current && !isStreaming) {
      void load(true);
    }
    wasStreamingRef.current = isStreaming;
  }, [isStreaming, load]);

  const isSubscription = isLocalSub || (isBolsterHq && vaultIsSub);
  const primaryRemainingPercent = useMemo(
    () =>
      isSubscription
        ? selectPrimaryRemainingPercent(usage, currentModelId)
        : null,
    [currentModelId, isSubscription, usage],
  );

  return {
    isSubscription,
    usage,
    primaryRemainingPercent,
    loading,
    refresh: () => void load(true),
  };
}
