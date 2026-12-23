import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { toast } from "sonner";
import { CommandPalette } from "./components/CommandPalette";
import { CompanySetupScreen } from "./components/CompanySetupScreen";
import { MiniAgentAvatar, MiniPersonAvatar } from "./components/DollArtwork";
import { DualSidePanel } from "./components/DualSidePanel";
import { FaIcon, type FaIconName } from "./components/FaIcon";
import { FileView } from "./components/files/FileView";
import { HqCanvasView } from "./components/HqCanvasView";
import { MyDayView } from "./components/MyDayView";
import { ResizeHandle } from "./components/ResizeHandle";
import { SettingsView } from "./components/SettingsView";
import { SidebarFiles } from "./components/sidebar/SidebarFiles";
import { SidebarSection } from "./components/sidebar/SidebarSection";
import { SlackChatView } from "./components/SlackChatView";
import {
  type VoiceDraft,
  type VoiceTarget,
  useVoiceTranscription,
} from "./hooks/useVoiceTranscription";
import { setStoredAuthToken } from "./platform/bridge";
import {
  canUserSeeAgent,
  canUserSeeChannel,
  useBolsterHqStore,
} from "./store/useBolsterHqStore";
import type { SettingsSectionId } from "./types";
import { readDraft, threadDraftKey, writeDraftBody } from "./chat/drafts";
import { splitFiles } from "./chat/files";
import { dmThreadKey } from "./lib/directMessages";
import { connectModels } from "./models/useModels";
import { CustomizePanel } from "./mods/CustomizePanel";
import {
  ModAnchor,
  ModHost,
  ModPage,
  ModPageLinks,
  ReplaceableView,
} from "./mods/ModHost";
import { connectMods, useMods } from "./mods/useMods";
import { connectWorkflows } from "./workflows/useWorkflows";
import "./bolster-hq.css";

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
          className="h-screen flex items-center justify-center p-6"
          style={{ background: "#131213", color: "#f5f2ed" }}
        >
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
    id: SettingsSectionId;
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
      { id: "subscriptions", label: "AI subscriptions", icon: "cpu" },
      { id: "vault", label: "Vault & credentials", icon: "shield" },
      { id: "routines", label: "Routines & cron", icon: "clock" },
      { id: "integrations", label: "Integrations", icon: "plug" },
    ],
  },
];

function BolsterHqShell({ onSwitchToClassicBerd }: BolsterHqAppProps) {
  const companyName = useBolsterHqStore((s) => s.companyName);
  const needsCompanySetup = useBolsterHqStore((s) => s.needsCompanySetup);
  const theme = useBolsterHqStore((s) => s.theme);
  const view = useBolsterHqStore((s) => s.view);
  const settingsSection = useBolsterHqStore((s) => s.settingsSection);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const activeChannelId = useBolsterHqStore((s) => s.activeChannelId);
  const activeDmId = useBolsterHqStore((s) => s.activeDmId);
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const channels = useBolsterHqStore((s) => s.channels);
  const tasks = useBolsterHqStore((s) => s.tasks);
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
  const openChannel = useBolsterHqStore((s) => s.openChannel);
  const openDm = useBolsterHqStore((s) => s.openDm);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const exitSettings = useBolsterHqStore((s) => s.exitSettings);
  const createChannel = useBolsterHqStore((s) => s.createChannel);
  const toggleSidebarCollapsed = useBolsterHqStore(
    (s) => s.toggleSidebarCollapsed,
  );
  const setMobileSidebarOpen = useBolsterHqStore((s) => s.setMobileSidebarOpen);
  const setSidebarWidth = useBolsterHqStore((s) => s.setSidebarWidth);
  const toggleSidePanel = useBolsterHqStore((s) => s.toggleSidePanel);
  const setCommandPaletteOpen = useBolsterHqStore(
    (s) => s.setCommandPaletteOpen,
  );

  const customizing = useMods((s) => s.panelOpen);
  const openCustomize = useMods((s) => s.openPanel);
  const closeCustomize = useMods((s) => s.closePanel);
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelPrivate, setNewChannelPrivate] = useState(false);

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
    const disconnectWorkflows = connectWorkflows();
    const disconnectMods = connectMods();
    const disconnectModels = connectModels();
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      disconnectSse();
      disconnectWorkflows();
      disconnectMods();
      disconnectModels();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [connectRealtimeEvents, hydrate, setNetworkOnline]);

  // Global FAANG-grade keyboard shortcuts (⌘K, ⌘B, ⌘\, ⌘⇧D)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      // The message box has taken it, as with ⌘B for bold.
      if (!mod || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!useBolsterHqStore.getState().commandPaletteOpen);
      } else if (
        key === "b" &&
        !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "")
      ) {
        e.preventDefault();
        toggleSidebarCollapsed();
      } else if (e.key === "\\") {
        e.preventDefault();
        toggleSidePanel();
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

  const visibleChannels = channels.filter((c) =>
    canUserSeeChannel(c, currentUserId),
  );
  const visibleAgents = agents.filter((a) => canUserSeeAgent(a, currentUserId));
  const myPendingTasksCount = tasks.filter(
    (t) => t.assigneeId === currentUserId && t.status !== "done",
  ).length;
  const effectivelyOffline = !isOnline || simulateOffline;

  const handleToggleSidebarButton = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setMobileSidebarOpen(!mobileSidebarOpen);
    } else {
      toggleSidebarCollapsed();
    }
  };

  if (needsCompanySetup) {
    return <CompanySetupScreen />;
  }

  return (
    <ModHost>
      <div
        className={`bolster-hq-root flex flex-col h-screen overflow-hidden ${theme === "dark" ? "bolster-dark" : ""}`}
      >
        {/* Top Header Bar */}
        <header
          data-part="topbar"
          className="shrink-0 z-40 flex items-center justify-between gap-3 px-4 py-2.5"
          style={{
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
              className="flex items-center gap-2.5 min-w-0"
            >
              <span
                className="w-7 h-7 rounded-(--b-radius) flex items-center justify-center shrink-0"
                style={{ background: "var(--b-yellow)" }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 512 512"
                  aria-hidden="true"
                >
                  <path
                    fill="#1c1a1b"
                    d="M61 10h383v258H330v234H61zm89 82v349h83V170h131V92z"
                  />
                </svg>
              </span>
              <span
                className="font-medium text-sm leading-tight truncate"
                style={{
                  fontFamily: "var(--b-font-header)",
                  letterSpacing: "-0.02em",
                  color: "var(--b-header-fg)",
                }}
              >
                {companyName || "Bolster HQ"}
              </span>
            </button>
          </div>

          {/* Centered Search Bar (triggers ⌘K Command Palette) */}
          <div className="hidden md:flex items-center flex-1 max-w-md mx-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="relative w-full text-left pl-8 pr-11 py-1.5 rounded-(--b-radius) text-xs leading-normal transition"
              style={{
                background: "var(--b-header-surface)",
                color: "var(--b-header-muted)",
                border: "1px solid var(--b-header-border)",
              }}
            >
              <span className="absolute inset-y-0 left-2.5 flex items-center pointer-events-none">
                <FaIcon name="search" className="w-3.5 h-3.5" />
              </span>
              <span className="truncate block">
                Search brain, channels, repos, artifacts, or @agent…
              </span>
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
            <ModAnchor name="topbar.actions" />
            {view !== "settings" && (
              <button
                type="button"
                data-mod-safe
                onClick={() =>
                  customizing
                    ? closeCustomize()
                    : openCustomize(useMods.getState().panelModId)
                }
                aria-pressed={customizing}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-(--b-radius) text-xs font-medium"
                style={{
                  background: "var(--b-header-surface)",
                  color: "var(--b-header-fg)",
                }}
                title="Change HQ by talking to an agent"
              >
                <FaIcon name="palette" className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Customize</span>
              </button>
            )}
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
                              onClick={() => openSettings(item.id)}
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
                /* Slack-Style Workspace Sidebar */
                <div className="flex-1 flex flex-col min-h-0 p-2.5 overflow-hidden">
                  <div className="space-y-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => switchView("canvas")}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 font-medium transition"
                      style={
                        view === "canvas"
                          ? {
                              background: "var(--b-nav-active-bg)",
                              color: "var(--b-nav-active-fg)",
                            }
                          : { color: "var(--b-pitch)" }
                      }
                    >
                      <span className="flex items-center gap-2">
                        <FaIcon name="grid" className="w-4 h-4" />
                        <span>HQ canvas</span>
                      </span>
                      <span
                        className="text-xs px-1.5 py-0.5 rounded-full"
                        style={{
                          background: "var(--b-cement-200)",
                          color: "var(--b-pitch-600)",
                        }}
                      >
                        {people.filter((p) => p.online).length} live
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchView("myday")}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 font-medium transition"
                      style={
                        view === "myday"
                          ? {
                              background: "var(--b-nav-active-bg)",
                              color: "var(--b-nav-active-fg)",
                            }
                          : { color: "var(--b-pitch)" }
                      }
                    >
                      <span className="flex items-center gap-2">
                        <FaIcon name="checkSquare" className="w-4 h-4" />
                        <span>My day</span>
                      </span>
                      <span
                        className="text-xs px-1.5 py-0.5 rounded-full"
                        style={{
                          background: "var(--b-cement-200)",
                          color: "var(--b-pitch-600)",
                        }}
                      >
                        {myPendingTasksCount}
                      </span>
                    </button>
                    <ModPageLinks />
                    <ModAnchor name="sidebar.top" />
                  </div>

                  <div className="flex-1 overflow-y-auto b-scroll mt-4 space-y-4">
                    {/* Channels (= Projects) */}
                    <SidebarSection
                      id="channels"
                      title="Channels"
                      action={
                        <button
                          type="button"
                          onClick={() => setCreatingChannel((v) => !v)}
                          className="p-0.5 rounded-(--b-radius) b-hover-btn"
                          style={{ color: "var(--b-pitch-600)" }}
                          title="Create channel"
                          aria-label="Create channel"
                        >
                          <FaIcon name="plus" className="w-4 h-4" />
                        </button>
                      }
                    >
                      {creatingChannel && (
                        <div className="p-2 b-card space-y-1.5 mb-1.5">
                          <input
                            type="text"
                            value={newChannelName}
                            onChange={(e) => setNewChannelName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && newChannelName.trim()) {
                                createChannel(
                                  newChannelName,
                                  newChannelPrivate,
                                );
                                setNewChannelName("");
                                setNewChannelPrivate(false);
                                setCreatingChannel(false);
                              }
                            }}
                            placeholder="new-channel-name"
                            className="b-input w-full px-2 py-1 text-xs"
                          />
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setNewChannelPrivate((v) => !v)}
                              className="text-xs px-1.5 py-0.5 rounded-full b-hover-btn flex items-center gap-1"
                              style={{ color: "var(--b-pitch-600)" }}
                            >
                              {newChannelPrivate ? (
                                <FaIcon name="lock" className="w-3 h-3" />
                              ) : (
                                <FaIcon name="hash" className="w-3 h-3" />
                              )}
                              <span>
                                {newChannelPrivate ? "Private" : "Public"}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!newChannelName.trim()) return;
                                createChannel(
                                  newChannelName,
                                  newChannelPrivate,
                                );
                                setNewChannelName("");
                                setNewChannelPrivate(false);
                                setCreatingChannel(false);
                              }}
                              className="b-btn b-btn-bolster py-0.5 px-2"
                            >
                              Create
                            </button>
                          </div>
                        </div>
                      )}

                      {visibleChannels.map((ch) => {
                        const active =
                          view === "channel" && activeChannelId === ch.id;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => openChannel(ch.id, "chat")}
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 font-medium transition"
                            style={
                              active
                                ? {
                                    background: "var(--b-nav-active-bg)",
                                    color: "var(--b-nav-active-fg)",
                                  }
                                : { color: "var(--b-pitch)" }
                            }
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              {ch.private ? (
                                <FaIcon
                                  name="lock"
                                  className="w-4 h-4 shrink-0"
                                />
                              ) : (
                                <FaIcon
                                  name="hash"
                                  className="w-4 h-4 shrink-0"
                                />
                              )}
                              <span className="truncate">{ch.name}</span>
                            </span>
                            {ch.unread > 0 && (
                              <span
                                className="px-1.5 py-0.2 rounded-full text-[10px] font-medium"
                                style={{
                                  background: "var(--b-yellow)",
                                  color: "#1c1a1b",
                                }}
                              >
                                {ch.unread}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </SidebarSection>

                    <SidebarFiles />

                    {/* Direct Messages (Teammates + Visible Agents; excludes current user) */}
                    <SidebarSection
                      id="direct-messages"
                      title="Direct messages"
                    >
                      {people
                        .filter((p) => p.id !== currentUserId)
                        .map((p) => {
                          const dmKey = `person:${p.id}`;
                          const active = view === "dm" && activeDmId === dmKey;
                          return (
                            <button
                              key={dmKey}
                              type="button"
                              onClick={() => openDm(dmKey)}
                              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 text-left transition"
                              style={
                                active
                                  ? {
                                      background: "var(--b-nav-active-bg)",
                                      color: "var(--b-nav-active-fg)",
                                    }
                                  : { color: "var(--b-pitch)" }
                              }
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <MiniPersonAvatar person={p} size={20} />
                                <span className="truncate">{p.name}</span>
                              </span>
                            </button>
                          );
                        })}
                      {visibleAgents.map((a) => {
                        const dmKey = `agent:${a.id}`;
                        const active = view === "dm" && activeDmId === dmKey;
                        return (
                          <button
                            key={dmKey}
                            type="button"
                            onClick={() => openDm(dmKey)}
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-(--b-radius) text-sm leading-5 text-left transition"
                            style={
                              active
                                ? {
                                    background: "var(--b-nav-active-bg)",
                                    color: "var(--b-nav-active-fg)",
                                  }
                                : { color: "var(--b-pitch)" }
                            }
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <MiniAgentAvatar agent={a} size={20} />
                              <span className="truncate">{a.handle}</span>
                            </span>
                            {a.private && (
                              <FaIcon
                                name="lock"
                                className="w-3.5 h-3.5 shrink-0"
                              />
                            )}
                          </button>
                        );
                      })}
                    </SidebarSection>
                    <ModAnchor name="sidebar.bottom" />
                  </div>
                </div>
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
                  className="p-1.5 rounded-(--b-radius) b-hover-btn transition"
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
              getStartWidth={() => sidebarWidth}
              onResize={setSidebarWidth}
              onReset={() => setSidebarWidth(240)}
              title="Drag to resize sidebar (double-click to reset)"
            />
          )}

          {/* Main Workspace Stage */}
          <main
            data-part="main"
            className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col"
          >
            <ModAnchor
              name="page.top"
              props={{
                view,
                channelId: view === "channel" ? activeChannelId : undefined,
              }}
            />
            <div className="flex-1 min-h-0">
              {view === "canvas" && (
                <ReplaceableView view="canvas">
                  <HqCanvasView
                    activeVoiceTarget={voice.activeTarget}
                    onToggleVoice={(t) => void voice.toggle(t)}
                  />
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
              {view === "file" && <FileView />}
              {view === "settings" && (
                <SettingsView onSwitchToClassicBerd={onSwitchToClassicBerd} />
              )}
            </div>
          </main>

          {/* Collapsible & Resizable Right Dual Side Panel */}
          <DualSidePanel />
          {view !== "settings" && <CustomizePanel />}
        </div>

        {/* ⌘K Command Palette */}
        <CommandPalette />
      </div>
    </ModHost>
  );
}

export function BolsterHqApp(props: BolsterHqAppProps) {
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
