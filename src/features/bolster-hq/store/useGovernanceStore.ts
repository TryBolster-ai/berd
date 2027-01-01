import { toast } from "sonner";
import { create } from "zustand";
import { resolveEscalationPath, type EscalationHop } from "../lib/orgChart";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "./useBolsterHqStore";

export type ApprovalTier = "read" | "internal" | "external" | "financial";
export type ApprovalMode = "auto" | "ask";

export type ApprovalPolicyMap = Record<ApprovalTier, ApprovalMode>;

export interface ScopedGrantRecord {
  id: string;
  scope: string;
  toolName: string;
  grantedBy: string;
  runs: number;
  createdAt: string;
}

export interface NeedsYouRecord {
  id: string;
  originAgentId: string;
  ownerId: string | null;
  ownerName: string;
  escalationPath: EscalationHop[];
  category: "product" | "external" | "financial" | string;
  kind: string;
  scope: string;
  toolName: string;
  appName: string;
  title: string;
  meta: string;
  financial: boolean;
  status: "pending" | "approved" | "denied";
  decidedBy?: string | null;
  createdAt: string;
  decidedAt?: string | null;
}

export interface WebsiteSourceRecord {
  id: string;
  url: string;
  cadence: string;
  pageCount: number;
  lastSyncedAt: string | null;
}

export interface SubscriptionQuotaRecord {
  provider: string;
  planLabel: string;
  pct5h: number;
  pctWeek: number;
  tokens5h: number;
  tokensWeek: number;
  resetsInMinutes: number;
}

export interface BrowserDriverSession {
  pageId: string;
  actorId: string;
  actorLabel: string;
  source: "central" | "agent";
  control: "agent" | "human";
  paused: boolean;
  url: string;
  step: string;
  cursor: { xPct: number; yPct: number; label: string };
  updatedAt: string;
}

const DEFAULT_POLICY: ApprovalPolicyMap = {
  read: "auto",
  internal: "auto",
  external: "ask",
  financial: "ask",
};

const SEED_NEEDS_YOU: NeedsYouRecord[] = [
  {
    id: "seed-ny-1",
    originAgentId: "finance",
    ownerId: "priya",
    ownerName: "Priya Patel",
    escalationPath: [
      { id: "finance", kind: "agent", name: "@finance" },
      { id: "coo", kind: "agent", name: "@coo" },
      { id: "priya", kind: "person", name: "Priya Patel" },
    ],
    category: "financial",
    kind: "Payment",
    scope: "#finance",
    toolName: "stripe.refund",
    appName: "Stripe",
    title: "Issue $640.00 partial refund for Oakridge Deposit #908",
    meta: "Financial guardrail · Payments always require human approval",
    financial: true,
    status: "pending",
    createdAt: new Date(Date.now() - 14 * 60_000).toISOString(),
  },
  {
    id: "seed-ny-2",
    originAgentId: "coder",
    ownerId: "sarah",
    ownerName: "Sarah Chen",
    escalationPath: [
      { id: "coder", kind: "agent", name: "@coder" },
      { id: "sarah", kind: "person", name: "Sarah Chen" },
    ],
    category: "product",
    kind: "Product PR",
    scope: "Bolster App",
    toolName: "github.merge_pr",
    appName: "GitHub",
    title: "Merge PR #412 — Fix invoice tax rounding on split draws",
    meta: "24/24 tests passing · Ready for engineering sign-off",
    financial: false,
    status: "pending",
    createdAt: new Date(Date.now() - 32 * 60_000).toISOString(),
  },
  {
    id: "seed-ny-3",
    originAgentId: "ads-optimizer",
    ownerId: "elena",
    ownerName: "Elena Brooks",
    escalationPath: [
      { id: "ads-optimizer", kind: "agent", name: "@ads-optimizer" },
      { id: "marketing", kind: "agent", name: "@marketing" },
      { id: "elena", kind: "person", name: "Elena Brooks" },
    ],
    category: "external",
    kind: "Campaign publish",
    scope: "#growth",
    toolName: "meta.publish_campaign",
    appName: "Meta Ads",
    title: "Scale Q1 contractor video variant (+38% ROAS lift)",
    meta: "@ads-optimizer verified lift → @marketing reviewed copy",
    financial: false,
    status: "pending",
    createdAt: new Date(Date.now() - 55 * 60_000).toISOString(),
  },
];

const SEED_HANDLED: NeedsYouRecord[] = [
  {
    id: "seed-hd-1",
    originAgentId: "security",
    ownerId: "devon",
    ownerName: "Devon Park",
    escalationPath: [
      { id: "security", kind: "agent", name: "@security" },
      { id: "devon", kind: "person", name: "Devon Park" },
    ],
    category: "external",
    kind: "Auto-handled",
    scope: "#security",
    toolName: "iam.audit",
    appName: "AWS",
    title: "Rotated staging webhook secret within policy bounds",
    meta: "Resolved without human interruption",
    financial: false,
    status: "approved",
    decidedBy: "Policy (Auto)",
    createdAt: new Date(Date.now() - 90 * 60_000).toISOString(),
    decidedAt: new Date(Date.now() - 88 * 60_000).toISOString(),
  },
];

const SEED_QUOTAS: Record<string, SubscriptionQuotaRecord> = {
  anthropic: {
    provider: "anthropic",
    planLabel: "Claude Max",
    pct5h: 34,
    pctWeek: 22,
    tokens5h: 170_000,
    tokensWeek: 880_000,
    resetsInMinutes: 142,
  },
  openai: {
    provider: "openai",
    planLabel: "ChatGPT Pro",
    pct5h: 18,
    pctWeek: 14,
    tokens5h: 108_000,
    tokensWeek: 700_000,
    resetsInMinutes: 215,
  },
  google: {
    provider: "google",
    planLabel: "Google AI Ultra",
    pct5h: 9,
    pctWeek: 11,
    tokens5h: 90_000,
    tokensWeek: 880_000,
    resetsInMinutes: 188,
  },
};

/** The invented items above are only for the demo workspace, whose people they name.
    Real companies saw them as well while nothing waited for them, such as a refund to
    approve, given to whoever leads the company. */
function withoutDemoItems(items: NeedsYouRecord[]): NeedsYouRecord[] {
  const isDemo = useBolsterHqStore
    .getState()
    .people.some((p) => p.id === SEED_NEEDS_YOU[0].ownerId);
  return isDemo ? items : items.filter((i) => !i.id.startsWith("seed-"));
}

function rehydrateRouting(all: NeedsYouRecord[]): NeedsYouRecord[] {
  const items = withoutDemoItems(all);
  const { people, agents } = useBolsterHqStore.getState();
  if (!people.length) return items;
  return items.map((item) => {
    const resolved = resolveEscalationPath(people, agents, item.originAgentId);
    return {
      ...item,
      ownerId: resolved.ownerId,
      ownerName: resolved.ownerName,
      escalationPath: resolved.path,
    };
  });
}

interface GovernanceState {
  loaded: boolean;
  policy: ApprovalPolicyMap;
  grants: ScopedGrantRecord[];
  pending: NeedsYouRecord[];
  handled: NeedsYouRecord[];
  brainSyncApps: string[];
  websites: WebsiteSourceRecord[];
  mcpEndpoint: string;
  quotas: Record<string, SubscriptionQuotaRecord>;
  browserSessions: Record<string, BrowserDriverSession>;
  notchOpen: boolean;
  browserModalPageId: string | null;

  refresh: () => Promise<void>;
  refreshQuotas: () => Promise<void>;
  setTierPolicy: (tier: ApprovalTier, mode: ApprovalMode) => Promise<void>;
  revokeGrant: (grantId: string) => Promise<void>;
  createEscalation: (input: {
    originAgentId: string;
    title: string;
    meta?: string;
    kind?: string;
    category?: string;
    scope?: string;
    toolName?: string;
    appName?: string;
    financial?: boolean;
  }) => Promise<NeedsYouRecord>;
  decideEscalation: (
    id: string,
    decision: "approve" | "deny",
    trustScope?: boolean,
  ) => Promise<void>;
  setBrainSyncApp: (appId: string, enabled: boolean) => Promise<void>;
  addWebsiteSource: (url: string, cadence?: string) => Promise<void>;
  attachBrowserSession: (input: {
    pageId: string;
    actorId: string;
    actorLabel: string;
    source?: "central" | "agent";
    url?: string;
    step?: string;
  }) => Promise<void>;
  controlBrowserSession: (
    pageId: string,
    action: "takeover" | "handback" | "pause" | "resume" | "release",
  ) => Promise<void>;
  setNotchOpen: (open: boolean) => void;
  openBrowserModal: (pageId: string | null) => void;
}

const baseUrl = () => useBolsterHqStore.getState().controlPlaneUrl;

export const useGovernanceStore = create<GovernanceState>((set, get) => ({
  loaded: false,
  policy: { ...DEFAULT_POLICY },
  grants: [],
  pending: SEED_NEEDS_YOU,
  handled: SEED_HANDLED,
  brainSyncApps: ["notion", "google-drive"],
  websites: [],
  mcpEndpoint: `${typeof window !== "undefined" ? window.location.origin : "https://hq.bolsterbuilt.com"}/api/v1/mcp`,
  quotas: SEED_QUOTAS,
  browserSessions: {},
  notchOpen: false,
  browserModalPageId: null,

  refresh: async () => {
    try {
      const [gov, sessionsRes] = await Promise.all([
        callHqServer<{
          policy: ApprovalPolicyMap;
          grants: ScopedGrantRecord[];
          brainSync: { enabledApps: string[]; websites: WebsiteSourceRecord[] };
          needsYou: { pending: NeedsYouRecord[]; handled: NeedsYouRecord[] };
          mcpEndpoint: string;
        }>("GET", "/api/v1/governance", undefined, baseUrl()),
        callHqServer<{ sessions: BrowserDriverSession[] }>(
          "GET",
          "/api/v1/browser-sessions",
          undefined,
          baseUrl(),
        ).catch(() => ({ sessions: [] })),
      ]);

      const pending =
        gov.needsYou.pending.length > 0 || gov.needsYou.handled.length > 0
          ? gov.needsYou.pending
          : rehydrateRouting(get().pending);
      const handled =
        gov.needsYou.handled.length > 0 || gov.needsYou.pending.length > 0
          ? gov.needsYou.handled
          : withoutDemoItems(get().handled);

      const sessionMap: Record<string, BrowserDriverSession> = {};
      for (const s of sessionsRes.sessions ?? []) {
        sessionMap[s.pageId] = s;
      }

      set({
        loaded: true,
        policy: { ...DEFAULT_POLICY, ...gov.policy, financial: "ask" },
        grants: gov.grants ?? [],
        pending,
        handled,
        brainSyncApps:
          gov.brainSync.enabledApps.length > 0
            ? gov.brainSync.enabledApps
            : get().brainSyncApps,
        websites: gov.brainSync.websites ?? [],
        mcpEndpoint: gov.mcpEndpoint || get().mcpEndpoint,
        browserSessions: sessionMap,
      });
    } catch {
      // Offline/local demo fallback keeps re-routed seed items responsive
      set((s) => ({
        loaded: true,
        pending: rehydrateRouting(s.pending),
      }));
    }
  },

  refreshQuotas: async () => {
    try {
      const res = await callHqServer<{
        quotas: Record<string, SubscriptionQuotaRecord>;
      }>("GET", "/api/v1/ai/quotas", undefined, baseUrl());
      if (res?.quotas) {
        set({ quotas: res.quotas });
      }
    } catch {
      // Keep cached/default quota gauges
    }
  },

  setTierPolicy: async (tier, mode) => {
    if (tier === "financial") {
      toast.error("Payments are hard-locked to Always ask");
      return;
    }
    const prev = get().policy;
    set({ policy: { ...prev, [tier]: mode } });
    try {
      const res = await callHqServer<{ policy: ApprovalPolicyMap }>(
        "PUT",
        "/api/v1/governance/policy",
        { tier, mode },
        baseUrl(),
      );
      set({ policy: { ...DEFAULT_POLICY, ...res.policy, financial: "ask" } });
    } catch (err) {
      set({ policy: prev });
      toast.error(
        err instanceof Error ? err.message : "Could not update approval policy",
      );
    }
  },

  revokeGrant: async (grantId) => {
    const prev = get().grants;
    set({ grants: prev.filter((g) => g.id !== grantId) });
    try {
      const res = await callHqServer<{ grants: ScopedGrantRecord[] }>(
        "DELETE",
        `/api/v1/governance/grants/${encodeURIComponent(grantId)}`,
        undefined,
        baseUrl(),
      );
      set({ grants: res.grants });
      toast.success("Scoped grant revoked");
    } catch (err) {
      set({ grants: prev });
      toast.error(
        err instanceof Error ? err.message : "Could not revoke grant",
      );
    }
  },

  createEscalation: async (input) => {
    const { people, agents } = useBolsterHqStore.getState();
    const resolved = resolveEscalationPath(people, agents, input.originAgentId);
    const optimistic: NeedsYouRecord = {
      id: `ny-${Date.now()}`,
      originAgentId: input.originAgentId.replace(/^@/, ""),
      ownerId: resolved.ownerId,
      ownerName: resolved.ownerName,
      escalationPath: resolved.path,
      category: input.category ?? (input.financial ? "financial" : "external"),
      kind: input.kind ?? (input.financial ? "Payment" : "Approval gate"),
      scope: input.scope ?? "#general",
      toolName: input.toolName ?? "hq.outbound",
      appName: input.appName ?? "Bolster HQ",
      title: input.title,
      meta:
        input.meta ??
        `Bubbled up: ${resolved.path.map((p) => p.name).join(" → ")}`,
      financial: Boolean(input.financial),
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ pending: [optimistic, ...s.pending] }));

    try {
      const res = await callHqServer<{ item: NeedsYouRecord }>(
        "POST",
        "/api/v1/needs-you",
        input,
        baseUrl(),
      );
      set((s) => {
        const rest = s.pending.filter((p) => p.id !== optimistic.id);
        return res.item.status === "pending"
          ? { pending: [res.item, ...rest] }
          : { pending: rest, handled: [res.item, ...s.handled] };
      });
      return res.item;
    } catch {
      return optimistic;
    }
  },

  decideEscalation: async (id, decision, trustScope = false) => {
    const { pending: prevPending, handled, grants } = get();
    const target = prevPending.find((p) => p.id === id);
    if (!target) return;

    const now = new Date().toISOString();
    const actor = useBolsterHqStore
      .getState()
      .people.find((p) => p.id === useBolsterHqStore.getState().currentUserId);
    const decided: NeedsYouRecord = {
      ...target,
      status: decision === "deny" ? "denied" : "approved",
      decidedBy: actor?.name ?? "You",
      decidedAt: now,
    };

    set((s) => ({
      pending: s.pending.filter((p) => p.id !== id),
      handled: [decided, ...s.handled],
      grants:
        decision === "approve" && trustScope && !target.financial
          ? [
              {
                id: `grant-local-${Date.now()}`,
                scope: target.scope,
                toolName: target.toolName,
                grantedBy: actor?.name ?? "You",
                runs: 1,
                createdAt: now,
              },
              ...s.grants,
            ]
          : s.grants,
    }));

    if (id.startsWith("seed-")) {
      toast.success(
        trustScope && !target.financial
          ? `Approved & trusted in ${target.scope}`
          : decision === "deny"
            ? "Action declined"
            : "Approved",
      );
      return;
    }

    try {
      const res = await callHqServer<{
        pending: NeedsYouRecord[];
        handled: NeedsYouRecord[];
        grant?: ScopedGrantRecord | null;
        /** What HQ did right after it was approved, such as paying a partner. */
        execution?: { done?: string; error?: string } | null;
      }>(
        "POST",
        `/api/v1/needs-you/${encodeURIComponent(id)}/decide`,
        { decision, trustScope },
        baseUrl(),
      );
      set((s) => ({
        pending: res.pending,
        handled: res.handled,
        grants: res.grant
          ? [
              res.grant,
              ...s.grants.filter((g) => !g.id.startsWith("grant-local-")),
            ]
          : s.grants,
      }));
      // The decision stands either way, so it must not look as if it was done.
      if (res.execution?.error) toast.error(res.execution.error);
      else if (res.execution?.done) toast.success(res.execution.done);
    } catch (err) {
      /* It waits for them again. The server lets only some people decide, and what it
         refused used to stay under "Handled" as approved while nothing happened. */
      set({ pending: prevPending, handled, grants });
      toast.error(
        err instanceof Error ? err.message : "HQ could not save your decision",
      );
    }
  },

  setBrainSyncApp: async (appId, enabled) => {
    const prev = get().brainSyncApps;
    const next = enabled
      ? Array.from(new Set([...prev, appId]))
      : prev.filter((a) => a !== appId);
    set({ brainSyncApps: next });
    try {
      await callHqServer(
        "PUT",
        "/api/v1/governance/brain-sync",
        { appId, enabled },
        baseUrl(),
      );
    } catch (err) {
      // Only an admin may. It used to stay on, though nothing was saved.
      set({ brainSyncApps: prev });
      toast.error(
        err instanceof Error ? err.message : "HQ could not save that",
      );
    }
  },

  addWebsiteSource: async (url, cadence = "6h") => {
    const clean = url.trim();
    if (!clean) return;
    const optimistic: WebsiteSourceRecord = {
      id: `web-${Date.now()}`,
      url: clean,
      cadence,
      pageCount: 1,
      lastSyncedAt: new Date().toISOString(),
    };
    set((s) => ({ websites: [...s.websites, optimistic] }));
    try {
      const res = await callHqServer<{
        brainSync: { websites: WebsiteSourceRecord[] };
      }>(
        "POST",
        "/api/v1/governance/websites",
        { url: clean, cadence },
        baseUrl(),
      );
      if (res?.brainSync?.websites) {
        set({ websites: res.brainSync.websites });
      }
      toast.success(`Added ${clean} to Brain crawl`);
    } catch (err) {
      set((s) => ({
        websites: s.websites.filter((w) => w.id !== optimistic.id),
      }));
      toast.error(err instanceof Error ? err.message : "Could not add website");
    }
  },

  attachBrowserSession: async (input) => {
    const optimistic: BrowserDriverSession = {
      pageId: input.pageId,
      actorId: input.actorId,
      actorLabel: input.actorLabel,
      source: input.source ?? "agent",
      control: "agent",
      paused: false,
      url: input.url ?? "",
      step: input.step ?? "Inspecting page",
      cursor: { xPct: 42, yPct: 44, label: `${input.actorLabel} · acting` },
      updatedAt: new Date().toISOString(),
    };
    set((s) => ({
      browserSessions: { ...s.browserSessions, [input.pageId]: optimistic },
    }));
    try {
      await callHqServer(
        "POST",
        "/api/v1/browser-sessions/attach",
        input,
        baseUrl(),
      );
    } catch {
      // Local fallback active
    }
  },

  controlBrowserSession: async (pageId, action) => {
    set((s) => {
      const cur = s.browserSessions[pageId];
      if (!cur) return s;
      if (action === "release") {
        const next = { ...s.browserSessions };
        delete next[pageId];
        return { browserSessions: next };
      }
      const next: BrowserDriverSession = {
        ...cur,
        control:
          action === "takeover"
            ? "human"
            : action === "handback"
              ? "agent"
              : cur.control,
        paused:
          action === "pause" || action === "takeover"
            ? true
            : action === "resume" || action === "handback"
              ? false
              : cur.paused,
        updatedAt: new Date().toISOString(),
      };
      return { browserSessions: { ...s.browserSessions, [pageId]: next } };
    });

    try {
      await callHqServer(
        "POST",
        `/api/v1/browser-sessions/${encodeURIComponent(pageId)}/control`,
        { action },
        baseUrl(),
      );
    } catch {
      // Local optimistic update remains
    }
  },

  setNotchOpen: (open) => set({ notchOpen: open }),
  openBrowserModal: (pageId) => set({ browserModalPageId: pageId }),
}));

/** Wires governance SSE updates and initial fetch once when HQ mounts. */
export function connectGovernance() {
  void useGovernanceStore.getState().refresh();
  void useGovernanceStore.getState().refreshQuotas();

  // What happened while the connection was gone was missed.
  const offConnected = onRealtime("connected", () => {
    void useGovernanceStore.getState().refresh();
  });
  const offNeeds = onRealtime("needs_you_updated", () => {
    void useGovernanceStore.getState().refresh();
  });
  const offGov = onRealtime("governance_updated", () => {
    void useGovernanceStore.getState().refresh();
  });
  const offBrowser = onRealtime("browser_session_updated", (data) => {
    const session = data.session as BrowserDriverSession | null | undefined;
    const pageId = String(session?.pageId ?? data.pageId ?? "");
    if (!pageId) return;
    useGovernanceStore.setState((s) => {
      const next = { ...s.browserSessions };
      if (!session) delete next[pageId];
      else next[pageId] = session;
      return { browserSessions: next };
    });
  });

  // Live re-route cached Needs You escalations whenever Org Chart reporting wires change
  const offStore = useBolsterHqStore.subscribe((state, prev) => {
    if (state.people !== prev.people || state.agents !== prev.agents) {
      useGovernanceStore.setState((s) => ({
        pending: rehydrateRouting(s.pending),
        handled: withoutDemoItems(s.handled),
      }));
    }
  });

  return () => {
    offConnected();
    offNeeds();
    offGov();
    offBrowser();
    offStore();
  };
}
