import { create } from "zustand";
import {
  callHqServer,
  HqServerError,
  resolveControlPlaneBaseUrl,
} from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type {
  Counting,
  Days,
  Incoming,
  MarketingHub,
  MarketingHubSummary,
  MarketingNumbers,
  MarketingTabId,
} from "./types";

export const ROOT = "/api/v1/marketing";
export const serverUrl = () => useBolsterHqStore.getState().controlPlaneUrl;
export const call = <T>(method: string, path: string, body?: unknown) =>
  callHqServer<T>(method, `${ROOT}${path}`, body, serverUrl());
export const at = (id: string) => `/${encodeURIComponent(id)}`;

export const wordsOf = (err: unknown) =>
  err instanceof Error ? err.message : "HQ could not do that";

/** The whole address of something that people outside reach: the website's tag, footage,
    and the pages of creators and partners. */
export function publicUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base =
    resolveControlPlaneBaseUrl(serverUrl()) || window.location.origin;
  return `${base.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

interface MarketingState {
  hubs: MarketingHubSummary[];
  /** False until the server has answered once. */
  loaded: boolean;
  /** Why the last reading did not work. A hub that was made up on the spot used to stand
      in for it, and nobody could tell. */
  failed: string | null;
  details: Record<string, MarketingHub>;
  /** By hub, for the days that are chosen. */
  numbers: Record<string, MarketingNumbers & { of: Days }>;
  incoming: Record<string, Incoming>;
  activeId: string | null;
  activeTab: MarketingTabId;
  days: Days;
  counting: Counting;
  addDialogOpen: boolean;

  refresh: () => Promise<void>;
  loadHub: (id: string) => Promise<void>;
  loadNumbers: (id: string) => Promise<void>;
  loadIncoming: (id: string) => Promise<void>;
  setTab: (tab: MarketingTabId) => void;
  setDays: (days: Days) => void;
  setCounting: (counting: Counting) => void;
  setAddDialogOpen: (open: boolean) => void;
}

export const useMarketing = create<MarketingState>((set, get) => ({
  hubs: [],
  loaded: false,
  failed: null,
  details: {},
  numbers: {},
  incoming: {},
  activeId: null,
  activeTab: "overview",
  days: 30,
  counting: "hq",
  addDialogOpen: false,

  refresh: async () => {
    try {
      const { hubs } = await call<{ hubs: MarketingHubSummary[] }>("GET", "");
      set((s) => ({
        hubs,
        loaded: true,
        failed: null,
        activeId: hubs.some((h) => h.id === s.activeId)
          ? s.activeId
          : (hubs[0]?.id ?? null),
      }));
    } catch (err) {
      set({ failed: wordsOf(err) });
    }
  },

  loadHub: async (id) => {
    try {
      const { hub } = await call<{ hub: MarketingHub }>("GET", at(id));
      if (!isChanging(id)) showHub(hub);
      set({ failed: null });
    } catch (err) {
      // Deleted, or made private by its owner.
      if (err instanceof HqServerError && err.status === 404) forgetHub(id);
      else set({ failed: wordsOf(err) });
    }
  },

  loadNumbers: async (id) => {
    const { days } = get();
    try {
      const found = await call<MarketingNumbers>(
        "GET",
        `${at(id)}/numbers?days=${days}`,
      );
      // Somebody may have chosen other days meanwhile.
      if (get().days === days)
        set((s) => ({
          numbers: { ...s.numbers, [id]: { ...found, of: days } },
        }));
    } catch (err) {
      set({ failed: wordsOf(err) });
    }
  },

  loadIncoming: async (id) => {
    try {
      const found = await call<Incoming>("GET", `${at(id)}/events`);
      set((s) => ({ incoming: { ...s.incoming, [id]: found } }));
    } catch (err) {
      set({ failed: wordsOf(err) });
    }
  },

  setTab: (activeTab) => set({ activeTab }),
  setDays: (days) => {
    set({ days });
    const { activeId, loadNumbers } = get();
    if (activeId) void loadNumbers(activeId);
  },
  setCounting: (counting) => set({ counting }),
  setAddDialogOpen: (addDialogOpen) => set({ addDialogOpen }),
}));

/** Shows a hub as the server has it. */
export function showHub(hub: MarketingHub) {
  const { id, name, domain, productId, status, visibility } = hub;
  const { ownerId, sample, updatedAt } = hub;
  const summary: MarketingHubSummary = {
    ...{ id, name, domain, productId, status, visibility },
    ...{ ownerId, sample, updatedAt },
  };
  useMarketing.setState((s) => ({
    details: { ...s.details, [id]: hub },
    hubs: s.hubs.some((h) => h.id === id)
      ? s.hubs.map((h) => (h.id === id ? summary : h))
      : [...s.hubs, summary],
  }));
}

export function forgetHub(id: string) {
  useMarketing.setState((s) => {
    const { [id]: _gone, ...details } = s.details;
    const hubs = s.hubs.filter((h) => h.id !== id);
    return {
      details,
      hubs,
      activeId: s.activeId === id ? (hubs[0]?.id ?? null) : s.activeId,
    };
  });
}

/* Changes that are on their way, by hub. While there are any, the screen is ahead of the
   server, and what the server said about one of them would undo the others for a moment. */
const changing = new Map<string, number>();
export const isChanging = (id: string) => (changing.get(id) ?? 0) > 0;

/** Counts a change in, and gives back what counts it out. That says whether it was the
    only one, so that its answer can be shown. */
export function beginChange(id: string) {
  const before = changing.get(id) ?? 0;
  changing.set(id, before + 1);
  let wasAlone = before === 0;
  if (!wasAlone) overlapped.add(id);
  return () => {
    const left = (changing.get(id) ?? 1) - 1;
    changing.set(id, left);
    if (overlapped.has(id)) wasAlone = false;
    if (left === 0) overlapped.delete(id);
    return { wasAlone, isLast: left === 0 };
  };
}
const overlapped = new Set<string>();

/** Everything about a hub that is on screen, once more. */
export async function reloadHub(id: string) {
  const s = useMarketing.getState();
  await Promise.all([
    s.loadHub(id),
    s.numbers[id] && s.loadNumbers(id),
    s.incoming[id] && s.loadIncoming(id),
  ]);
}

export function openMarketing(id?: string, tab?: MarketingTabId) {
  useMarketing.setState((s) => ({
    activeId: id ?? s.activeId ?? s.hubs[0]?.id ?? null,
    activeTab: tab ?? s.activeTab,
  }));
  useBolsterHqStore.getState().switchView("marketing");
}

/** Keeps Marketing current for as long as HQ is open. */
export function connectMarketing() {
  const load = () => void useMarketing.getState().refresh();
  load();
  const stops = [
    // Also after signing in, before which there was nothing to load.
    onRealtime("connected", load),
    onRealtime("workspace_refresh", load),
    onRealtime("marketing_changed", ({ hubId }) => {
      load();
      const id = String(hubId);
      // One that nobody looked at is read when somebody does.
      if (useMarketing.getState().details[id]) void reloadHub(id);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
