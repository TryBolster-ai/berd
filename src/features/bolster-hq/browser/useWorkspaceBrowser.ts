import { create } from "zustand";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { HqViewId } from "../types";

export interface WorkspaceBrowserTab {
  /** Stable identifier (e.g. sidebar item id or generated tab id). */
  id: string;
  title: string;
  url: string;
  appId?: string;
  sidebarItemId?: string;
}

export type WorkspaceBrowserMode = "closed" | "full" | "split";

const WIDTH_KEY = "bolster-hq:workspace-browser:split-width";
const DEFAULT_SPLIT_WIDTH = 560;
const MIN_SPLIT_WIDTH = 340;
const MAX_SPLIT_WIDTH = 1200;

function readSplitWidth(): number {
  try {
    const raw = window.localStorage.getItem(WIDTH_KEY);
    const n = raw ? Number(raw) : Number.NaN;
    if (Number.isFinite(n) && n >= MIN_SPLIT_WIDTH && n <= MAX_SPLIT_WIDTH) {
      return n;
    }
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return DEFAULT_SPLIT_WIDTH;
}

function saveSplitWidth(width: number): void {
  try {
    window.localStorage.setItem(WIDTH_KEY, String(Math.round(width)));
  } catch {
    // Ignore storage errors.
  }
}

/** Picks the best HQ view to sit beside the browser in split mode or after closing it. */
function fallbackHqView(): HqViewId {
  const { lastWorkspaceView } = useBolsterHqStore.getState();
  if (
    lastWorkspaceView &&
    lastWorkspaceView !== "browser" &&
    lastWorkspaceView !== "apps" &&
    lastWorkspaceView !== "settings"
  ) {
    return lastWorkspaceView;
  }
  return "canvas";
}

export interface WorkspaceTabNav {
  url: string;
  title: string;
}

/** True when a tab's live URL has navigated away from its saved/pinned bookmark URL. */
export function isAwayFromSaved(
  savedUrl: string,
  currentUrl?: string,
): boolean {
  if (!currentUrl) return false;
  try {
    const a = new URL(savedUrl);
    const b = new URL(currentUrl);
    const hostA = a.hostname.toLowerCase().replace(/^www\./, "");
    const hostB = b.hostname.toLowerCase().replace(/^www\./, "");
    if (hostA !== hostB) return true;
    const pathA = a.pathname.replace(/\/+$/, "") || "/";
    const pathB = b.pathname.replace(/\/+$/, "") || "/";
    return pathA !== pathB || a.search !== b.search;
  } catch {
    return savedUrl !== currentUrl;
  }
}

/** Short host label for "Return to app.asana.com". */
export function hostLabelOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}

interface WorkspaceBrowserState {
  activeTab: WorkspaceBrowserTab | null;
  recentTabs: WorkspaceBrowserTab[];
  /** Live URL & title of each open tab, kept separate from its saved bookmark URL. */
  tabNav: Record<string, WorkspaceTabNav>;
  /** Pending explicit navigation target for a tab (e.g. "Return to saved location"). */
  pendingNav: Record<string, { url: string; nonce: number }>;
  viewMode: WorkspaceBrowserMode;
  splitWidth: number;
  openTab: (
    tab: WorkspaceBrowserTab,
    mode?: Exclude<WorkspaceBrowserMode, "closed">,
  ) => void;
  setViewMode: (mode: WorkspaceBrowserMode) => void;
  toggleSplit: () => void;
  closeBrowser: () => void;
  updateTabMeta: (
    id: string,
    patch: Partial<Pick<WorkspaceBrowserTab, "title" | "url">>,
  ) => void;
  returnTabToSaved: (tab: WorkspaceBrowserTab) => void;
  clearPendingNav: (id: string, nonce: number) => void;
  setSplitWidth: (width: number) => void;
}

/** Tracks the Arc-style embedded web tab inside Bolster HQ (full stage or split screen
    beside any workspace view). Kept inside `features/bolster-hq` with no `src/app/` imports
    so the web bundle stays light while the desktop app lazy-loads the native WKWebView pane. */
export const useWorkspaceBrowser = create<WorkspaceBrowserState>(
  (set, get) => ({
    activeTab: null,
    recentTabs: [],
    tabNav: {},
    pendingNav: {},
    viewMode: "closed",
    splitWidth:
      typeof window !== "undefined" ? readSplitWidth() : DEFAULT_SPLIT_WIDTH,

    openTab: (tab, mode = "full") => {
      set((s) => {
        const nextRecent = [
          tab,
          ...s.recentTabs.filter((t) => t.id !== tab.id),
        ].slice(0, 12);
        return {
          activeTab: tab,
          recentTabs: nextRecent,
          viewMode: mode,
        };
      });
      const hq = useBolsterHqStore.getState();
      if (mode === "full") {
        hq.switchView("browser");
      } else if (hq.view === "browser" || hq.view === "apps") {
        hq.switchView(fallbackHqView());
      }
    },

    setViewMode: (mode) => {
      const { activeTab } = get();
      if (mode !== "closed" && !activeTab) return;
      set({ viewMode: mode });
      const hq = useBolsterHqStore.getState();
      if (mode === "full") {
        hq.switchView("browser");
      } else if (mode === "split") {
        if (hq.view === "browser" || hq.view === "apps") {
          hq.switchView(fallbackHqView());
        }
      } else if (hq.view === "browser") {
        hq.switchView(fallbackHqView());
      }
    },

    toggleSplit: () => {
      const { viewMode, activeTab } = get();
      if (!activeTab) return;
      if (viewMode === "split") {
        get().setViewMode("full");
      } else {
        get().setViewMode("split");
      }
    },

    closeBrowser: () => {
      set({ viewMode: "closed" });
      const hq = useBolsterHqStore.getState();
      if (hq.view === "browser") {
        hq.switchView(fallbackHqView());
      }
    },

    updateTabMeta: (id, patch) => {
      set((s) => {
        const prev = s.tabNav[id];
        const nextUrl = patch.url ?? prev?.url ?? s.activeTab?.url ?? "";
        const nextTitle =
          patch.title ?? prev?.title ?? s.activeTab?.title ?? "";
        return {
          tabNav: {
            ...s.tabNav,
            [id]: { url: nextUrl, title: nextTitle },
          },
          activeTab:
            s.activeTab && s.activeTab.id === id
              ? { ...s.activeTab, ...patch }
              : s.activeTab,
          recentTabs: s.recentTabs.map((t) =>
            t.id === id ? { ...t, ...patch } : t,
          ),
        };
      });
    },

    returnTabToSaved: (tab) => {
      const nonce = Date.now();
      set((s) => ({
        tabNav: {
          ...s.tabNav,
          [tab.id]: { url: tab.url, title: tab.title },
        },
        pendingNav: {
          ...s.pendingNav,
          [tab.id]: { url: tab.url, nonce },
        },
        activeTab:
          s.activeTab && s.activeTab.id === tab.id ? { ...tab } : s.activeTab,
      }));
      get().openTab(tab, get().viewMode === "split" ? "split" : "full");
    },

    clearPendingNav: (id, nonce) => {
      set((s) => {
        if (s.pendingNav[id]?.nonce !== nonce) return s;
        const { [id]: _removed, ...rest } = s.pendingNav;
        return { pendingNav: rest };
      });
    },

    setSplitWidth: (width) => {
      const clamped = Math.max(
        MIN_SPLIT_WIDTH,
        Math.min(MAX_SPLIT_WIDTH, width),
      );
      saveSplitWidth(clamped);
      set({ splitWidth: clamped });
    },
  }),
);

/** Opens a pinned sidebar link or web app inside Bolster HQ's embedded browser. */
export function openWorkspaceTab(
  tab: WorkspaceBrowserTab,
  mode: "full" | "split" = "full",
): void {
  useWorkspaceBrowser.getState().openTab(tab, mode);
}
