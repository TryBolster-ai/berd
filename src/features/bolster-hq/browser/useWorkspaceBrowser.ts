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

interface WorkspaceBrowserState {
  activeTab: WorkspaceBrowserTab | null;
  recentTabs: WorkspaceBrowserTab[];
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
  setSplitWidth: (width: number) => void;
}

/** Tracks the Arc-style embedded web tab inside Bolster HQ (full stage or split screen
    beside any workspace view). Kept inside `features/bolster-hq` with no `src/app/` imports
    so the web bundle stays light while the desktop app lazy-loads the native WKWebView pane. */
export const useWorkspaceBrowser = create<WorkspaceBrowserState>(
  (set, get) => ({
    activeTab: null,
    recentTabs: [],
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
      set((s) => ({
        activeTab:
          s.activeTab && s.activeTab.id === id
            ? { ...s.activeTab, ...patch }
            : s.activeTab,
        recentTabs: s.recentTabs.map((t) =>
          t.id === id ? { ...t, ...patch } : t,
        ),
      }));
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
