import { toast } from "sonner";
import { create } from "zustand";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
import type {
  FormatLifecycle,
  SocialFormat,
  SocialHook,
  SocialHub,
  SocialHubSummary,
  SocialPlatformId,
  SocialPost,
  SocialPrivateProfile,
  SocialRosterEntry,
  SocialTabId,
} from "./types";

interface SocialState {
  /** Starts empty so offline/test renders never inject unexpected Stuff rows. */
  hubs: SocialHubSummary[];
  hubById: Record<string, SocialHub>;
  rosterById: Record<string, SocialRosterEntry[]>;
  activeId: string | null;
  activeTab: SocialTabId;
  activePostId: string | null;
  /** When non-null, My socials launches Bolton's live inline private co-browse stage on this post. */
  coBrowsePostId: string | null;
  myProfile: SocialPrivateProfile | null;
  myQueue: SocialPost[];
  addDialogOpen: boolean;
  loading: boolean;

  setActiveTab: (tab: SocialTabId) => void;
  setActivePostId: (postId: string | null) => void;
  setCoBrowsePostId: (postId: string | null) => void;
  setAddDialogOpen: (open: boolean) => void;
  refreshList: () => Promise<SocialHubSummary[]>;
  loadHub: (id: string) => Promise<SocialHub | null>;
  loadMe: () => Promise<void>;
}

const baseUrl = () => useBolsterHqStore.getState().controlPlaneUrl;

function summarizeLocal(hub: SocialHub, userId: string): SocialHubSummary {
  const pendingAll = hub.posts.filter((p) => p.status === "assigned");
  return {
    id: hub.id,
    name: hub.name,
    domain: hub.domain,
    brandHandle: hub.brandHandle,
    status: hub.status,
    visibility: hub.visibility,
    ownerId: hub.ownerId,
    myPendingCount: pendingAll.filter((p) => p.personId === userId).length,
    totalPendingCount: pendingAll.length,
    postedCount: hub.posts.filter((p) => p.status === "posted").length,
    risingFormats: hub.formats.filter(
      (f) => f.lifecycle === "new" || f.lifecycle === "rising",
    ).length,
    updatedAt: hub.updatedAt,
  };
}

function applyHubUpdate(
  hub: SocialHub,
  roster?: SocialRosterEntry[],
): SocialHub {
  const userId = useBolsterHqStore.getState().currentUserId || "sarah";
  const summary = summarizeLocal(hub, userId);
  useSocial.setState((s) => {
    const exists = s.hubs.some((h) => h.id === hub.id);
    const hubs = exists
      ? s.hubs.map((h) => (h.id === hub.id ? summary : h))
      : [summary, ...s.hubs];
    const nextQueue = [
      ...s.myQueue.filter((q) => q.hubId !== hub.id),
      ...hub.posts
        .filter((p) => p.personId === userId && p.status !== "skipped")
        .map((p) => ({ ...p, hubId: hub.id, hubName: hub.name })),
    ];
    return {
      hubs,
      hubById: { ...s.hubById, [hub.id]: hub },
      rosterById: roster ? { ...s.rosterById, [hub.id]: roster } : s.rosterById,
      myQueue: nextQueue,
    };
  });
  return hub;
}

export const useSocial = create<SocialState>((set, get) => ({
  hubs: [],
  hubById: {},
  rosterById: {},
  activeId: null,
  activeTab: "my-socials",
  activePostId: null,
  coBrowsePostId: null,
  myProfile: null,
  myQueue: [],
  addDialogOpen: false,
  loading: false,

  setActiveTab: (activeTab) => set({ activeTab }),
  setActivePostId: (activePostId) => set({ activePostId }),
  setCoBrowsePostId: (coBrowsePostId) => set({ coBrowsePostId }),
  setAddDialogOpen: (addDialogOpen) => set({ addDialogOpen }),

  refreshList: async () => {
    try {
      const res = await callHqServer<{ hubs: SocialHubSummary[] }>(
        "GET",
        "/api/v1/social",
        undefined,
        baseUrl(),
      );
      const hubs = res.hubs ?? [];
      const curActive = get().activeId;
      const nextActive =
        curActive && hubs.some((h) => h.id === curActive)
          ? curActive
          : (hubs[0]?.id ?? null);
      set({ hubs, activeId: nextActive });
      if (nextActive && !get().hubById[nextActive]) {
        void get().loadHub(nextActive);
      }
      return hubs;
    } catch {
      return get().hubs;
    }
  },

  loadHub: async (id) => {
    if (!id) return null;
    set({ loading: true });
    try {
      const res = await callHqServer<{
        hub: SocialHub;
        roster: SocialRosterEntry[];
      }>(
        "GET",
        `/api/v1/social/${encodeURIComponent(id)}`,
        undefined,
        baseUrl(),
      );
      if (res.hub) {
        applyHubUpdate(res.hub, res.roster);
        return res.hub;
      }
      return null;
    } catch {
      return get().hubById[id] ?? null;
    } finally {
      set({ loading: false });
    }
  },

  loadMe: async () => {
    try {
      const res = await callHqServer<{
        profile: SocialPrivateProfile;
        queue: SocialPost[];
      }>("GET", "/api/v1/social/me", undefined, baseUrl());
      set({
        myProfile: res.profile ?? null,
        myQueue: res.queue ?? [],
      });
    } catch {
      // Offline / server not reachable
    }
  },
}));

/** Opens a Social hub in HQ's main stage and loads its latest data. */
export function openSocial(id?: string, tab?: SocialTabId) {
  const state = useSocial.getState();
  const targetId = id ?? state.activeId ?? state.hubs[0]?.id ?? null;
  useSocial.setState({
    activeId: targetId,
    ...(tab ? { activeTab: tab } : {}),
  });
  useBolsterHqStore.getState().switchView("social");
  if (targetId) {
    void state.loadHub(targetId);
  } else {
    void state.refreshList().then((list) => {
      if (list[0]?.id) void useSocial.getState().loadHub(list[0].id);
    });
  }
  void state.loadMe();
}

/** Jumps directly from My day → Needs you into My socials with Bolton's co-browser active on `postId`. */
export function openSocialPostWithBolton(hubId: string, postId: string) {
  useSocial.setState({
    activeId: hubId,
    activeTab: "my-socials",
    activePostId: postId,
    coBrowsePostId: postId,
  });
  useBolsterHqStore.getState().switchView("social");
  void useSocial.getState().loadHub(hubId);
  void useSocial.getState().loadMe();
}

export const socialApi = {
  async createHub(input: {
    name: string;
    domain: string;
    brandHandle: string;
    visibility: "company" | "private";
    withStarterData: boolean;
  }) {
    const res = await callHqServer<{
      hub: SocialHub;
      roster: SocialRosterEntry[];
      summary: SocialHubSummary;
    }>("POST", "/api/v1/social", input, baseUrl());
    applyHubUpdate(res.hub, res.roster);
    useSocial.setState({ activeId: res.hub.id, activeTab: "my-socials" });
    useBolsterHqStore.getState().switchView("social");
    void useSocial.getState().loadMe();
    return res.hub;
  },

  async updateMyAccount(
    platform: SocialPlatformId,
    patch: { connected?: boolean; handle?: string },
  ) {
    const prev = useSocial.getState().myProfile;
    if (prev) {
      const exists = prev.accounts.some((a) => a.platform === platform);
      const accounts = exists
        ? prev.accounts.map((a) =>
            a.platform === platform ? { ...a, ...patch } : a,
          )
        : [
            ...prev.accounts,
            {
              platform,
              connected: Boolean(patch.connected),
              handle: patch.handle ?? "",
            },
          ];
      useSocial.setState({ myProfile: { ...prev, accounts } });
    }
    try {
      const res = await callHqServer<{ profile: SocialPrivateProfile }>(
        "PATCH",
        `/api/v1/social/me/accounts/${encodeURIComponent(platform)}`,
        patch,
        baseUrl(),
      );
      useSocial.setState({ myProfile: res.profile });
      const activeId = useSocial.getState().activeId;
      if (activeId) void useSocial.getState().loadHub(activeId);
      return res.profile;
    } catch (err) {
      if (prev) useSocial.setState({ myProfile: prev });
      toast.error(
        err instanceof Error ? err.message : "Could not update account",
      );
      throw err;
    }
  },

  async updateMyVoice(patch: {
    voiceSummary?: string;
    voiceRules?: string[];
    addRule?: string;
    weeklyCap?: number;
  }) {
    const res = await callHqServer<{ profile: SocialPrivateProfile }>(
      "PATCH",
      "/api/v1/social/me/voice",
      patch,
      baseUrl(),
    );
    useSocial.setState({ myProfile: res.profile });
    const activeId = useSocial.getState().activeId;
    if (activeId) void useSocial.getState().loadHub(activeId);
    return res.profile;
  },

  async scanResearch(hubId: string) {
    const res = await callHqServer<{
      hub: SocialHub;
      created: SocialFormat | null;
    }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/research/scan`,
      {},
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    toast.success(
      res.created
        ? `Discovered format: ${res.created.name}`
        : "Research formats up to date",
    );
    return res;
  },

  async syncOutcomes(hubId: string) {
    const res = await callHqServer<{ hub: SocialHub }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/research/sync-outcomes`,
      {},
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    toast.success("Synced saves & leads into format lifecycle");
    return res.hub;
  },

  async setFormatLifecycle(
    hubId: string,
    formatId: string,
    lifecycle: FormatLifecycle,
  ) {
    const prevHub = useSocial.getState().hubById[hubId];
    if (prevHub) {
      applyHubUpdate({
        ...prevHub,
        formats: prevHub.formats.map((f) =>
          f.id === formatId ? { ...f, lifecycle } : f,
        ),
      });
    }
    try {
      const res = await callHqServer<{ hub: SocialHub }>(
        "PATCH",
        `/api/v1/social/${encodeURIComponent(hubId)}/formats/${encodeURIComponent(formatId)}`,
        { lifecycle },
        baseUrl(),
      );
      return applyHubUpdate(res.hub);
    } catch (err) {
      if (prevHub) applyHubUpdate(prevHub);
      toast.error(
        err instanceof Error ? err.message : "Could not update format",
      );
      throw err;
    }
  },

  async addWatchlist(
    hubId: string,
    input: { handle: string; platform: SocialPlatformId },
  ) {
    const res = await callHqServer<{ hub: SocialHub }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/watchlist`,
      input,
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    toast.success(`Added ${input.handle} to watchlist`);
    return res.hub;
  },

  async extractWatchlist(hubId: string, watchlistId: string) {
    const res = await callHqServer<{
      hub: SocialHub;
      format: SocialFormat;
      hook: SocialHook;
    }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/watchlist/${encodeURIComponent(watchlistId)}/extract`,
      {},
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    toast.success(`Extracted format & hook from outlier`);
    return res;
  },

  async createPost(
    hubId: string,
    input: Partial<SocialPost> & { text: string },
  ) {
    const res = await callHqServer<{
      hub: SocialHub;
      post: SocialPost;
      roster: SocialRosterEntry[];
    }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/posts`,
      input,
      baseUrl(),
    );
    applyHubUpdate(res.hub, res.roster);
    void useGovernanceStore.getState().refresh();
    toast.success(
      res.post.personId === "brand"
        ? `Published to ${res.hub.brandHandle}`
        : `Sent to ${res.post.personName}’s Needs you`,
    );
    return res.post;
  },

  async repurposeInput(hubId: string, input: { kind: string; input: string }) {
    const res = await callHqServer<{
      hub: SocialHub;
      created: SocialPost[];
    }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/repurpose`,
      input,
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    void useGovernanceStore.getState().refresh();
    toast.success(
      `Generated ${res.created.length} staggered posts in Needs you`,
    );
    return res.created;
  },

  async updatePost(hubId: string, postId: string, patch: Partial<SocialPost>) {
    const res = await callHqServer<{
      hub: SocialHub;
      post: SocialPost;
      learnedRule: string | null;
    }>(
      "PATCH",
      `/api/v1/social/${encodeURIComponent(hubId)}/posts/${encodeURIComponent(postId)}`,
      patch,
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    if (res.learnedRule) {
      void useSocial.getState().loadMe();
      toast.success(`Saved · Voice learned: ${res.learnedRule}`);
    }
    return res;
  },

  async publishPost(hubId: string, postId: string) {
    const res = await callHqServer<{
      hub: SocialHub;
      roster: SocialRosterEntry[];
    }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/posts/${encodeURIComponent(postId)}/publish`,
      {},
      baseUrl(),
    );
    applyHubUpdate(res.hub, res.roster);
    void useGovernanceStore.getState().refresh();
    return res.hub;
  },

  async fixOverlap(hubId: string, postId: string) {
    const res = await callHqServer<{ hub: SocialHub }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/posts/${encodeURIComponent(postId)}/fix-overlap`,
      {},
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    toast.success("Rewritten & staggered ≥90m apart");
    return res.hub;
  },

  async toggleRoutine(hubId: string, routineId: string, enabled: boolean) {
    const prevHub = useSocial.getState().hubById[hubId];
    if (prevHub) {
      applyHubUpdate({
        ...prevHub,
        routines: prevHub.routines.map((r) =>
          r.id === routineId ? { ...r, enabled } : r,
        ),
      });
    }
    try {
      const res = await callHqServer<{ hub: SocialHub }>(
        "PATCH",
        `/api/v1/social/${encodeURIComponent(hubId)}/routines/${encodeURIComponent(routineId)}`,
        { enabled },
        baseUrl(),
      );
      return applyHubUpdate(res.hub);
    } catch (err) {
      if (prevHub) applyHubUpdate(prevHub);
      toast.error(
        err instanceof Error ? err.message : "Could not update routine",
      );
      throw err;
    }
  },

  async runRoutine(hubId: string, routineId: string) {
    const res = await callHqServer<{ hub: SocialHub; statusNote: string }>(
      "POST",
      `/api/v1/social/${encodeURIComponent(hubId)}/routines/${encodeURIComponent(routineId)}/run`,
      {},
      baseUrl(),
    );
    applyHubUpdate(res.hub);
    void useGovernanceStore.getState().refresh();
    toast.success(res.statusNote || "Routine ran");
    return res.hub;
  },
};

/** Connects Social state to HQ realtime events once on app mount. */
export function connectSocial() {
  const refreshAll = () => {
    void useSocial.getState().refreshList();
    void useSocial.getState().loadMe();
    const activeId = useSocial.getState().activeId;
    if (activeId) void useSocial.getState().loadHub(activeId);
  };

  refreshAll();

  const offConnected = onRealtime("connected", refreshAll);
  const offRefresh = onRealtime("workspace_refresh", refreshAll);
  const offSocial = onRealtime("social_changed", (data) => {
    void useSocial.getState().refreshList();
    void useSocial.getState().loadMe();
    const hubId = typeof data.hubId === "string" ? data.hubId : null;
    const activeId = useSocial.getState().activeId;
    const target = hubId && hubId !== "me" ? hubId : activeId;
    if (target) void useSocial.getState().loadHub(target);
  });

  const offUser = useBolsterHqStore.subscribe((state, prev) => {
    if (state.currentUserId !== prev.currentUserId) {
      void useSocial.getState().loadMe();
    }
  });

  return () => {
    offConnected();
    offRefresh();
    offSocial();
    offUser();
  };
}
