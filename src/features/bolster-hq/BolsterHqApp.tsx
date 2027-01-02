import {
  Component,
  type ErrorInfo,
  lazy,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { toast } from "sonner";
import { AppWindow } from "./apps/AppDialog";
import { AppsView } from "./apps/AppsView";
import { connectApps, openAppsMarketplace } from "./apps/useApps";
import { BrowserCoBrowseModal } from "./browser/BrowserCoBrowseModal";
import { useWorkspaceBrowser } from "./browser/useWorkspaceBrowser";
import { WorkspaceBrowserStage } from "./browser/WorkspaceBrowserStage";
import { CodingShortcutsDialog } from "./components/CodingShortcutsDialog";
import { CommandPalette } from "./components/CommandPalette";
import { CompanySetupScreen } from "./components/CompanySetupScreen";
import { MiniPersonAvatar } from "./components/DollArtwork";
import { DualSidePanel } from "./components/DualSidePanel";
import { FaIcon, type FaIconName } from "./components/FaIcon";
import { FilesLayer } from "./files/drive/FilesLayer";
import { connectPreviews } from "./files/previews/connect";
import { connectFiles } from "./files/useFiles";
import { useFileLinks } from "./files/links";
import { HqCanvasView } from "./components/HqCanvasView";
import { HqMark } from "./components/HqMark";
import { MobileTabBar } from "./components/MobileTabBar";
import { MyDayView } from "./components/MyDayView";
import { NotchApprovalBar } from "./components/NotchApprovalBar";
import { OpeningScreen } from "./components/OpeningScreen";
import { ResizeHandle } from "./components/ResizeHandle";
import { SettingsView } from "./components/SettingsView";
import { WorkspaceSidebar } from "./components/sidebar/WorkspaceSidebar";
import { SlackChatView } from "./components/SlackChatView";
import {
  type VoiceDraft,
  type VoiceTarget,
  useVoiceTranscription,
} from "./hooks/useVoiceTranscription";
import { detectRuntimePlatform, setStoredAuthToken } from "./platform/bridge";
import { useMobileNative } from "./platform/useMobileNative";
import { isOpening, useBolsterHqStore } from "./store/useBolsterHqStore";
import type { SettingsSectionId } from "./types";
import { readDraft, threadDraftKey, writeDraftBody } from "./chat/drafts";
import { splitFiles } from "./chat/files";
import { dmThreadKey } from "./lib/directMessages";
import { loadTwice } from "./lib/loadTwice";
import { connectModels } from "./models/useModels";
import { CustomizePanel } from "./mods/CustomizePanel";
import { OpensLater } from "./components/OpensLater";
import { ModHost, ModPage, ReplaceableView } from "./mods/ModHost";
import { ModSlot } from "./mods/ModSlot";
import { connectMods } from "./mods/useMods";
import { isOnCodingPage, useOnCodingPage } from "./products/code/onCodingPage";
import {
  jumpToNextLocalChange,
  useLocalChangesSummary,
} from "./store/localChangesSummary";
import { connectScripts } from "./databases/scripts/useScripts";
import { connectDatabases, useDatabases } from "./databases/useDatabases";
import { DatabaseDialog } from "./databases/DatabaseDialog";
import { AddMarketingDialog } from "./marketing/AddMarketingDialog";
import { connectMarketing, useMarketing } from "./marketing/useMarketing";
import { AddSocialDialog } from "./social/AddSocialDialog";
import { connectSocial, useSocial } from "./social/useSocial";
import {
  connectProducts,
  openProduct,
  useProducts,
} from "./products/useProducts";
import { FilesWithStuff } from "./stuff/FilesWithStuff";
import { connectStuff } from "./stuff/useStuff";
import {
  connectGovernance,
  useGovernanceStore,
} from "./store/useGovernanceStore";
import { UpdateButton } from "./updates/UpdateButton";
import { connectUpdates, screensCameUp } from "./updates/useUpdates";
import { connectWorkflows } from "./workflows/useWorkflows";
import "./bolster-hq.css";

// Fetched when someone opens a product, so that opening HQ does not wait for it.
const ProductsView = lazy(() =>
  loadTwice(async () => ({
    default: (await import("./products/ProductsView")).ProductsView,
  })),
);
const DatabaseView = lazy(() =>
  loadTwice(async () => ({
    default: (await import("./databases/DatabaseView")).DatabaseView,
  })),
);
const MarketingView = lazy(() =>
  loadTwice(async () => ({
    default: (await import("./marketing/MarketingView")).MarketingView,
  })),
);
const SocialView = lazy(() =>
  loadTwice(async () => ({
    default: (await import("./social/SocialView")).SocialView,
  })),
);

interface BolsterHqAppProps {
  onSwitchToClassicBerd?: () => void;
}

class BolsterHqErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Unexpected error" };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[bolster-hq] UI error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="relative h-screen flex items-center justify-center p-6"
          style={{ background: "#131213", color: "#f5f2ed" }}
        >
          <div
            className="fixed inset-x-0 top-0 h-[52px] select-none"
            data-tauri-drag-region="deep"
          />
          <div className="max-w-md space-y-3 text-center">
            <div className="text-base font-medium">
              Bolster HQ encountered an unexpected error
            </div>
            <p className="text-xs opacity-75">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: "" })}
              className="px-4 py-2 rounded text-xs font-medium"
              style={{ background: "#fbff00", color: "#1c1a1b" }}
            >
              Recover workspace
            </button>
            {/* The next release may be the one that mends it. */}
            <div>
              <UpdateButton />
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const SETTINGS_NAV: Array<{
  title: string;
  items: Array<{
    /** "apps" is a page of the workspace. It is listed here too, because connections used
        to be in Settings, and for people without Apps in their sidebar. */
    id: SettingsSectionId | "apps";
    label: string;
    icon: FaIconName;
  }>;
}> = [
  {
    title: "Workspace",
    items: [
      { id: "general", label: "General", icon: "sliders" },
      { id: "members", label: "Members & roles", icon: "user" },
      { id: "agents", label: "Agents & harnesses", icon: "sparkles" },
      { id: "systems", label: "Design systems", icon: "brush" },
      { id: "mods", label: "Mods", icon: "palette" },
    ],
  },
  {
    title: "Knowledge & code",
    items: [
      { id: "brain", label: "Company brain", icon: "brain" },
      { id: "artifacts", label: "Repos & artifacts", icon: "layers" },
      { id: "storage", label: "Storage & S3", icon: "database" },
      { id: "repos", label: "Repositories", icon: "code" },
    ],
  },
  {
    title: "Models & security",
    items: [
      { id: "subscriptions", label: "AI models", icon: "cpu" },
      { id: "vault", label: "Vault & credentials", icon: "shield" },
      { id: "routines", label: "Routines & cron", icon: "clock" },
      { id: "apps", label: "Apps & integrations", icon: "plug" },
    ],
  },
];

function BolsterHqShell({ onSwitchToClassicBerd }: BolsterHqAppProps) {
  const companyName = useBolsterHqStore((s) => s.companyName);
  const opening = useBolsterHqStore(isOpening);
  const hydrated = useBolsterHqStore((s) => s.hydrated);
  const needsCompanySetup = useBolsterHqStore((s) => s.needsCompanySetup);
  const theme = useBolsterHqStore((s) => s.theme);
  useMobileNative(theme === "dark");
  const view = useBolsterHqStore((s) => s.view);
  const settingsSection = useBolsterHqStore((s) => s.settingsSection);
  const activeDmId = useBolsterHqStore((s) => s.activeDmId);
  const activeChannelId = useBolsterHqStore((s) => s.activeChannelId);
  const people = useBolsterHqStore((s) => s.people);
  const sidebarCollapsed = useBolsterHqStore((s) => s.sidebarCollapsed);
  const mobileSidebarOpen = useBolsterHqStore((s) => s.mobileSidebarOpen);
  const sidebarWidth = useBolsterHqStore((s) => s.sidebarWidth);
  const isOnline = useBolsterHqStore((s) => s.isOnline);
  const simulateOffline = useBolsterHqStore((s) => s.simulateOffline);
  const waiting = useBolsterHqStore((s) => s.outbox.length + s.unsentChanges);
  const syncingOutbox = useBolsterHqStore((s) => s.syncingOutbox);

  const hydrate = useBolsterHqStore((s) => s.hydrate);
  const connectRealtimeEvents = useBolsterHqStore(
    (s) => s.connectRealtimeEvents,
  );
  const setNetworkOnline = useBolsterHqStore((s) => s.setNetworkOnline);
  const flushOutbox = useBolsterHqStore((s) => s.flushOutbox);
  const toggleTheme = useBolsterHqStore((s) => s.toggleTheme);
  const switchView = useBolsterHqStore((s) => s.switchView);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const exitSettings = useBolsterHqStore((s) => s.exitSettings);
  const toggleSidebarCollapsed = useBolsterHqStore(
    (s) => s.toggleSidebarCollapsed,
  );
  const setMobileSidebarOpen = useBolsterHqStore((s) => s.setMobileSidebarOpen);
  const setSidebarWidth = useBolsterHqStore((s) => s.setSidebarWidth);
  const toggleSidePanel = useBolsterHqStore((s) => s.toggleSidePanel);
  const isCodingPage = useOnCodingPage();
  const browserTab = useWorkspaceBrowser((s) => s.activeTab);
  const browserMode = useWorkspaceBrowser((s) => s.viewMode);
  const browserSplitWidth = useWorkspaceBrowser((s) => s.splitWidth);
  const setBrowserSplitWidth = useWorkspaceBrowser((s) => s.setSplitWidth);
  const showSplitBrowser =
    Boolean(browserTab) &&
    browserMode === "split" &&
    view !== "browser" &&
    !isCodingPage;
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const myPendingCount = useGovernanceStore(
    (s) =>
      s.pending.filter((i) => !i.ownerId || i.ownerId === currentUserId).length,
  );
  const notchOpen = useGovernanceStore((s) => s.notchOpen);
  const setNotchOpen = useGovernanceStore((s) => s.setNotchOpen);
  const shortcutsOpen = useLocalChangesSummary((s) => s.shortcutsOpen);
  const setShortcutsOpen = useLocalChangesSummary((s) => s.setShortcutsOpen);
  const setCommandPaletteOpen = useBolsterHqStore(
    (s) => s.setCommandPaletteOpen,
  );

  const isMacDesktop = detectRuntimePlatform() === "tauri-macos";
  const [isMacFullscreen, setIsMacFullscreen] = useState(false);

  useEffect(() => {
    if (!isMacDesktop) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    void (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const appWindow = getCurrentWindow();
        const syncFullscreen = async () => {
          const fs = await appWindow.isFullscreen();
          if (!cancelled) setIsMacFullscreen(fs);
        };
        await syncFullscreen();
        const stop = await appWindow.onResized(() => {
          void syncFullscreen();
        });
        if (cancelled) stop();
        else unlisten = stop;
      } catch {
        // Non-Tauri environment fallback.
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isMacDesktop]);

  // Instant IDB + Backend SQL hydration, Google SSO callback handling, live SSE sync, and online/offline listeners
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash) {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const ssoToken = hashParams.get("sso_token");
      const ssoError = hashParams.get("sso_error");
      if (ssoToken) {
        setStoredAuthToken(ssoToken);
        useBolsterHqStore.setState({
          serverAuthenticated: true,
          needsCompanySetup: false,
        });
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
        toast.success("Signed in with Google Workspace (@bolsterbuilt.com)");
      } else if (ssoError) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
        toast.error(ssoError);
      }
    }
    void hydrate();
    const disconnectSse = connectRealtimeEvents();
    const disconnectApps = connectApps();
    const disconnectWorkflows = connectWorkflows();
    const disconnectMods = connectMods();
    const disconnectModels = connectModels();
    const disconnectFiles = connectFiles();
    const disconnectProducts = connectProducts();
    const disconnectDatabases = connectDatabases();
    const disconnectScripts = connectScripts();
    const disconnectMarketing = connectMarketing();
    const disconnectSocial = connectSocial();
    const disconnectStuff = connectStuff();
    const disconnectPreviews = connectPreviews();
    const disconnectGovernance = connectGovernance();
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      disconnectSse();
      disconnectApps();
      disconnectWorkflows();
      disconnectMods();
      disconnectModels();
      disconnectFiles();
      disconnectProducts();
      disconnectDatabases();
      disconnectScripts();
      disconnectMarketing();
      disconnectSocial();
      disconnectStuff();
      disconnectPreviews();
      disconnectGovernance();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [connectRealtimeEvents, hydrate, setNetworkOnline]);

  // Only now, with what the server says on screen, or the sign-in screen, or this device's
  // copy when the server cannot be reached. That copy is on screen before, but a release
  // that fails on newer data would then count as one that works, and the app would keep it.
  useEffect(() => {
    if (hydrated) screensCameUp();
  }, [hydrated]);

  useFileLinks();

  // Global FAANG-grade keyboard shortcuts (⌘K, ⌘B, ⌘\, ⌘⇧D, ⌥J, ⌘N, ⌘/)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const inField = ["INPUT", "TEXTAREA", "SELECT"].includes(
        document.activeElement?.tagName ?? "",
      );
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === "KeyJ") {
        if (jumpToNextLocalChange()) e.preventDefault();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      // The message box has taken it, as with ⌘B for bold.
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!useBolsterHqStore.getState().commandPaletteOpen);
      } else if (e.shiftKey && e.code === "Space") {
        e.preventDefault();
        useGovernanceStore
          .getState()
          .setNotchOpen(!useGovernanceStore.getState().notchOpen);
      } else if (e.key === "/" && !e.shiftKey) {
        e.preventDefault();
        const { shortcutsOpen, setShortcutsOpen } =
          useLocalChangesSummary.getState();
        setShortcutsOpen(!shortcutsOpen);
      } else if (e.shiftKey && key === "u") {
        if (jumpToNextLocalChange()) e.preventDefault();
      } else if (key === "n" && !e.shiftKey && !inField) {
        const { view: currentView } = useBolsterHqStore.getState();
        const { place, home } = useProducts.getState();
        const targetProductId =
          currentView === "product" && place.page === "product"
            ? place.productId
            : home?.products[0]?.id;
        if (targetProductId) {
          e.preventDefault();
          openProduct(targetProductId, { tab: "code", codingId: undefined });
        }
      } else if (
        key === "b" &&
        !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "")
      ) {
        e.preventDefault();
        toggleSidebarCollapsed();
      } else if (e.key === "\\") {
        e.preventDefault();
        // Where it is not shown it would open unseen, and stand there on the next page.
        if (!isOnCodingPage()) toggleSidePanel();
      } else if (e.shiftKey && key === "d") {
        e.preventDefault();
        toggleTheme();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    setCommandPaletteOpen,
    toggleSidePanel,
    toggleSidebarCollapsed,
    toggleTheme,
  ]);

  // Universal Voice Transcription wired across HQ Canvas, Channel/DM, and Thread inputs
  const voice = useVoiceTranscription(openVoiceDraft);

  // Stop voice cleanly on view transitions
  const stopVoice = voice.stop;
  const activeThreadId = useBolsterHqStore((s) => s.activeThread?.msgId);
  useEffect(() => {
    void view;
    void activeChannelId;
    void activeDmId;
    void activeThreadId;
    stopVoice(true);
  }, [view, activeChannelId, activeDmId, activeThreadId, stopVoice]);

  const effectivelyOffline = !isOnline || simulateOffline;

  const handleToggleSidebarButton = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setMobileSidebarOpen(!mobileSidebarOpen);
    } else {
      toggleSidebarCollapsed();
    }
  };

  if (opening) {
    return <OpeningScreen />;
  }

  if (needsCompanySetup) {
    return <CompanySetupScreen />;
  }

  return (
    <ModHost>
      <div
        className={`bolster-hq-root flex flex-col h-screen overflow-hidden ${theme === "dark" ? "bolster-dark" : ""}`}
      >
        {/* On a Mac the window has no bar of its own: this one moves it, and leaves
            room for its three buttons. */}
        <header
          data-part="topbar"
          className="shrink-0 z-40 flex h-[52px] select-none items-center justify-between gap-3 pr-4"
          data-tauri-drag-region="deep"
          style={{
            paddingLeft: isMacDesktop && !isMacFullscreen ? 86 : 16,
            background: "var(--b-header-bg)",
            color: "var(--b-header-fg)",
            borderBottom: "1px solid var(--b-header-border)",
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleToggleSidebarButton}
              className="p-2 rounded-(--b-radius) inline-flex items-center justify-center transition hover:bg-white/10"
              style={{ color: "var(--b-header-fg)" }}
              title={
                sidebarCollapsed
                  ? "Expand sidebar (⌘B)"
                  : "Collapse sidebar (⌘B)"
              }
              aria-label="Toggle sidebar"
            >
              <FaIcon name="panelLeft" className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              onClick={() => switchView("canvas")}
              className="w-7 h-7 rounded-(--b-radius) flex items-center justify-center shrink-0"
              style={{ background: "var(--b-yellow)" }}
              title="Go to HQ canvas"
              aria-label="Go to HQ canvas"
            >
              <HqMark size={18} />
            </button>
            <span
              className="font-medium text-sm leading-tight truncate cursor-default"
              style={{
                fontFamily: "var(--b-font-header)",
                letterSpacing: "-0.02em",
                color: "var(--b-header-fg)",
              }}
            >
              {companyName || "Bolster HQ"}
            </span>
          </div>

          {/* Opens the ⌘K palette. Only as wide as it needs, so that there is
              enough of the bar left to move the window by. */}
          <div className="hidden md:flex items-center justify-center flex-1 min-w-0 mx-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="relative w-64 lg:w-80 max-w-full text-left pl-8 pr-11 py-1.5 rounded-(--b-radius) text-xs leading-normal transition"
              style={{
                background: "var(--b-header-surface)",
                color: "var(--b-header-muted)",
                border: "1px solid var(--b-header-border)",
              }}
            >
              <span className="absolute inset-y-0 left-2.5 flex items-center pointer-events-none">
                <FaIcon name="search" className="w-3.5 h-3.5" />
              </span>
              <span className="truncate block">Search or ask Bolton…</span>
              <span
                className="absolute inset-y-0 right-2.5 flex items-center pointer-events-none text-xs"
                style={{ fontFamily: "var(--b-font-mono)" }}
              >
                ⌘K
              </span>
            </button>
          </div>

          {/* Right Status Pills */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setNotchOpen(!notchOpen)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium tabular-nums transition"
              style={
                myPendingCount > 0
                  ? {
                      background: "rgba(251, 255, 0, 0.18)",
                      color: "var(--b-yellow)",
                      border: "1px solid rgba(251, 255, 0, 0.35)",
                    }
                  : {
                      background: "var(--b-header-surface)",
                      color: "var(--b-header-muted)",
                    }
              }
              title="Open quick approvals & voice bar (⌘⇧Space)"
            >
              <span>
                {myPendingCount > 0
                  ? `${myPendingCount} need you`
                  : "All caught up"}
              </span>
            </button>
            <UpdateButton />
            <ModSlot name="topbar.actions" />
            {(effectivelyOffline || waiting > 0) && (
              <button
                type="button"
                onClick={() =>
                  effectivelyOffline
                    ? openSettings("general")
                    : void flushOutbox()
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-(--b-radius) text-xs font-medium"
                style={{
                  background: effectivelyOffline
                    ? "var(--b-orange-100)"
                    : "var(--b-blueprint-50)",
                  color: effectivelyOffline
                    ? "var(--b-orange-900)"
                    : "var(--b-blueprint-600)",
                }}
                title="Offline queue status"
              >
                {effectivelyOffline ? (
                  <FaIcon name="wifiOff" className="w-3.5 h-3.5" />
                ) : (
                  <FaIcon
                    name="refresh"
                    className="w-3.5 h-3.5"
                    spin={syncingOutbox}
                  />
                )}
                <span>
                  {effectivelyOffline
                    ? `Offline${waiting ? ` · ${waiting} queued` : ""}`
                    : syncingOutbox
                      ? `Syncing ${waiting}…`
                      : `${waiting} queued`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="md:hidden p-1.5 rounded-(--b-radius)"
              style={{
                background: "var(--b-header-surface)",
                color: "var(--b-header-fg)",
              }}
              aria-label="Search"
            >
              <FaIcon name="search" className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => switchView("canvas")}
              className="inline-flex items-center -space-x-1.5 px-2 py-1 rounded-(--b-radius)"
              style={{ background: "var(--b-header-surface)" }}
              title={`${people.filter((p) => p.online).length} teammates online`}
            >
              {people.slice(0, 4).map((p) => (
                <MiniPersonAvatar
                  key={p.id}
                  person={p}
                  size={22}
                  showOnlineDot={false}
                />
              ))}
              <span
                className="pl-2.5 pr-1 text-xs font-medium"
                style={{ color: "#d8d4d0" }}
              >
                {people.filter((p) => p.online).length} live
              </span>
            </button>
          </div>
        </header>

        {/* Body Split: Left Sidebar + Main Stage + Right Dual Side Panel */}
        <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden relative">
          {/* Mobile Sidebar Backdrop */}
          {mobileSidebarOpen && (
            <button
              type="button"
              aria-label="Close sidebar menu"
              className="fixed inset-0 z-20 md:hidden border-0 p-0"
              style={{ background: "rgba(0,0,0,0.45)" }}
              onClick={() => setMobileSidebarOpen(false)}
            />
          )}

          {/* Collapsible & Resizable Left Sidebar */}
          {(!sidebarCollapsed || mobileSidebarOpen) && (
            <aside
              data-part="sidebar"
              className={`${mobileSidebarOpen ? "fixed inset-y-0 left-0 z-30 flex pt-12 md:pt-0" : "hidden md:flex"} md:static shrink-0 flex-col min-h-0`}
              style={{
                width:
                  typeof window !== "undefined" && window.innerWidth >= 768
                    ? `${sidebarWidth}px`
                    : "256px",
                background: "var(--b-cement-100)",
                borderRight: "1px solid var(--b-cement-300)",
              }}
            >
              {view === "settings" ? (
                /* Dedicated Settings Navigation Sidebar */
                <div className="flex-1 flex flex-col min-h-0 p-2.5">
                  <button
                    type="button"
                    onClick={exitSettings}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-(--b-radius) text-xs font-medium b-hover-btn"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    <FaIcon name="arrowLeft" className="w-4 h-4" />
                    <span>Back to workspace</span>
                  </button>
                  <div className="px-2.5 pt-2 pb-1">
                    <div className="b-h text-xl leading-tight">Settings</div>
                  </div>
                  <div className="flex-1 overflow-y-auto b-scroll space-y-4 mt-1">
                    {SETTINGS_NAV.map((grp) => (
                      <div key={grp.title} className="space-y-0.5">
                        <div className="b-nav-heading px-2.5 py-1">
                          {grp.title}
                        </div>
                        {grp.items.map((item) => {
                          const active = settingsSection === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() =>
                                item.id === "apps"
                                  ? openAppsMarketplace()
                                  : openSettings(item.id)
                              }
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 font-medium transition"
                              style={
                                active
                                  ? {
                                      background: "var(--b-nav-active-bg)",
                                      color: "var(--b-nav-active-fg)",
                                    }
                                  : { color: "var(--b-pitch)" }
                              }
                            >
                              <FaIcon
                                name={item.icon}
                                className="w-4 h-4 shrink-0"
                              />
                              <span className="truncate">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <WorkspaceSidebar />
              )}

              {/* Sidebar Footer: Settings (left) + Subtle Sun/Moon Theme Toggle (right) */}
              <div
                data-mod-safe
                className="shrink-0 p-2.5 flex items-center justify-between gap-2"
                style={{ borderTop: "1px solid var(--b-cement-300)" }}
              >
                <button
                  type="button"
                  onClick={() =>
                    view === "settings"
                      ? exitSettings()
                      : openSettings("general")
                  }
                  className="flex items-center gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 font-medium b-hover-btn transition"
                  style={{ color: "var(--b-pitch)" }}
                >
                  <FaIcon name="settings" className="w-4 h-4" />
                  <span>Settings</span>
                </button>

                <button
                  type="button"
                  onClick={toggleTheme}
                  className="b-icon-btn b-hover-btn transition"
                  style={{ color: "var(--b-pitch-600)" }}
                  title={
                    theme === "dark"
                      ? "Switch to light mode (⌘⇧D)"
                      : "Switch to dark mode (⌘⇧D)"
                  }
                  aria-label={
                    theme === "dark"
                      ? "Switch to light mode"
                      : "Switch to dark mode"
                  }
                >
                  <FaIcon
                    name={theme === "dark" ? "sun" : "moon"}
                    className="w-4 h-4"
                  />
                </button>
              </div>
            </aside>
          )}

          {/* Desktop Left Sidebar Resize Handle */}
          {!sidebarCollapsed && (
            <ResizeHandle
              className="hidden md:block"
              direction="left"
              getSize={() => sidebarWidth}
              onResize={setSidebarWidth}
              onReset={() => setSidebarWidth(240)}
              label="Width of the sidebar"
              title="Drag to resize sidebar (double-click to reset)"
            />
          )}

          {/* Main Workspace Stage */}
          <main
            data-part="main"
            className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col"
          >
            <ModSlot
              name="page.top"
              props={{
                view,
                channelId: view === "channel" ? activeChannelId : undefined,
              }}
            />
            <div className="flex-1 min-h-0 flex min-w-0">
              <div className="flex-1 min-w-0 min-h-0">
                {view === "canvas" && (
                  <ReplaceableView view="canvas">
                    <HqCanvasView />
                  </ReplaceableView>
                )}
                {view === "myday" && (
                  <ReplaceableView view="myday">
                    <MyDayView />
                  </ReplaceableView>
                )}
                {view === "mod" && <ModPage />}
                {view === "channel" && (
                  <SlackChatView
                    mode="channel"
                    activeVoiceTarget={voice.activeTarget}
                    onToggleVoice={(t) => void voice.toggle(t)}
                  />
                )}
                {view === "dm" && (
                  <SlackChatView
                    mode="dm"
                    activeVoiceTarget={voice.activeTarget}
                    onToggleVoice={(t) => void voice.toggle(t)}
                  />
                )}
                {view === "file" && <FilesWithStuff />}
                {view === "product" && (
                  <OpensLater>
                    <ProductsView />
                  </OpensLater>
                )}
                {view === "database" && (
                  <OpensLater>
                    <DatabaseView />
                  </OpensLater>
                )}
                {view === "marketing" && (
                  <OpensLater>
                    <MarketingView />
                  </OpensLater>
                )}
                {view === "social" && (
                  <OpensLater>
                    <SocialView />
                  </OpensLater>
                )}
                {view === "apps" && <AppsView />}
                {view === "browser" && browserTab && (
                  <WorkspaceBrowserStage tab={browserTab} isSplit={false} />
                )}
                {view === "settings" && (
                  <SettingsView onSwitchToClassicBerd={onSwitchToClassicBerd} />
                )}
              </div>

              {showSplitBrowser && browserTab && (
                <>
                  <ResizeHandle
                    direction="right"
                    getSize={() => browserSplitWidth}
                    onResize={setBrowserSplitWidth}
                    onReset={() => setBrowserSplitWidth(560)}
                    label="Width of the split browser"
                    title="Drag to resize split view (double-click to reset)"
                  />
                  <div
                    className="shrink-0 min-h-0 min-w-0 flex flex-col"
                    style={{
                      width: browserSplitWidth,
                      maxWidth: "70%",
                      borderLeft: "1px solid var(--b-line-card)",
                    }}
                  >
                    <WorkspaceBrowserStage tab={browserTab} isSplit />
                  </div>
                </>
              )}
            </div>
          </main>

          {/* Collapsible & Resizable Right Dual Side Panel. Not on a coding page, which has a
              panel of its own with a design and a browser. Both used to stand there, with two
              of each. What is open in this one is kept for the other pages. */}
          {!isCodingPage && <DualSidePanel />}
          {view !== "settings" && <CustomizePanel />}
          <DatabaseAddModalHost />
          <MarketingAddModalHost />
          <SocialAddModalHost />
        </div>

        <MobileTabBar />

        {/* What comes later is drawn on top. An app can be asked for from an open file, and
            ⌘K works anywhere: under the window of an app it took the keyboard where nobody
            could see it. */}
        <FilesLayer />
        <AppWindow />
        <CommandPalette />
        <BrowserCoBrowseModal />
        <NotchApprovalBar
          activeVoiceTarget={voice.activeTarget}
          onToggleVoice={voice.toggle}
        />
        {shortcutsOpen && (
          <CodingShortcutsDialog onClose={() => setShortcutsOpen(false)} />
        )}
      </div>
    </ModHost>
  );
}

function DatabaseAddModalHost() {
  const open = useDatabases((s) => s.addDialogOpen);
  if (!open) return null;
  return (
    <DatabaseDialog
      onClose={() => useDatabases.getState().setAddDialogOpen(false)}
    />
  );
}

function MarketingAddModalHost() {
  const open = useMarketing((s) => s.addDialogOpen);
  if (!open) return null;
  return (
    <AddMarketingDialog
      onClose={() => useMarketing.getState().setAddDialogOpen(false)}
    />
  );
}

function SocialAddModalHost() {
  const open = useSocial((s) => s.addDialogOpen);
  if (!open) return null;
  return (
    <AddSocialDialog
      onClose={() => useSocial.getState().setAddDialogOpen(false)}
    />
  );
}

export function BolsterHqApp(props: BolsterHqAppProps) {
  // Outside of what can fail, and so are the updates.
  useEffect(connectUpdates, []);
  return (
    <BolsterHqErrorBoundary>
      <BolsterHqShell {...props} />
    </BolsterHqErrorBoundary>
  );
}

/** The draft that dictation writes into. Chosen when it starts, or speech meant
    for one thread would land in the next one opened. */
function openVoiceDraft(target: VoiceTarget): VoiceDraft {
  const s = useBolsterHqStore.getState();
  if (target === "canvas")
    return {
      read: () => s.canvasComposerDraft,
      write: s.setCanvasComposerDraft,
    };
  const key =
    target === "thread"
      ? threadDraftKey(s.activeThread?.msgId ?? "")
      : s.view === "dm"
        ? dmThreadKey(s.activeDmId, s.currentUserId)
        : s.activeChannelId;
  return {
    read: () => splitFiles(readDraft(key)).body,
    write: (text) => writeDraftBody(key, text),
  };
}
