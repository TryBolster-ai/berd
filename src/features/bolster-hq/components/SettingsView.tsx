import {
  AgentModelNotice,
  AgentModelPicker,
  AgentModelsLoader,
} from "../models/ModelPicker";
import { ModelsPanel } from "../models/ModelsPanel";
import { ModsSettings } from "../mods/ModsSettings";
import { lazy, useState } from "react";
import { toast } from "sonner";
import { loadTwice } from "../lib/loadTwice";
import {
  copyToClipboard,
  detectRuntimePlatform,
  triggerRoutineRun,
} from "../platform/bridge";
import { useProducts } from "../products/useProducts";
import { OpensLater } from "./OpensLater";
import { HARNESS_DIRECTORY } from "../seedData";
import {
  getAuthorizedBrainRepoIds,
  useBolsterHqStore,
} from "../store/useBolsterHqStore";
import type {
  DashboardWidgetType,
  HarnessCategoryName,
  RetentionOption,
} from "../types";
import { PageNeeds } from "../apps/AppNeeds";
import { openAppsMarketplace } from "../apps/useApps";
import { useMay } from "../lib/permissions";
import { useGovernanceStore } from "../store/useGovernanceStore";
import { Badge, Btn, Choose, Input } from "../ui";
import { MemberPermissions } from "./settings/MemberPermissions";
import { VaultPanel } from "./settings/VaultPanel";
import { FaIcon } from "./FaIcon";
import {
  AiUsageLivePanel,
  BlobStoreLivePanel,
  IngestionLivePanel,
  RoutinesLivePanel,
} from "./Milestone2Panels";
import {
  ArtifactReposLivePanel,
  GitWorktreesLivePanel,
} from "./Milestone3Panels";
import {
  AgentPluginsPanel,
  GoogleSsoSettingsPanel,
  OiKitWorkflowPanel,
} from "./OiKitAndSsoPanels";

interface SettingsViewProps {
  onSwitchToClassicBerd?: () => void;
}

const LazySystemsPage = lazy(() =>
  loadTwice(async () => ({
    default: (await import("../products/design/SystemsPage")).SystemsPage,
  })),
);

const HARNESS_CATEGORIES: HarnessCategoryName[] = [
  "Coding",
  "Design & UI",
  "Operations & general",
  "Media & ads",
  "Browser & QA",
];

export function SettingsView({ onSwitchToClassicBerd }: SettingsViewProps) {
  const section = useBolsterHqStore((s) => s.settingsSection);
  const selectedSystemId = useProducts((s) =>
    s.place.page === "systems" ? s.place.systemId : undefined,
  );
  const companyName = useBolsterHqStore((s) => s.companyName);
  const isDemoData = useBolsterHqStore((s) => s.isDemoData);
  const dbStats = useBolsterHqStore((s) => s.dbStats);
  const realtimeConnected = useBolsterHqStore((s) => s.realtimeConnected);
  const mayAdmin = useMay("admin");
  const serverAuthenticated = useBolsterHqStore((s) => s.serverAuthenticated);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const brainDocs = useBolsterHqStore((s) => s.brainDocs);
  const brainSelected = useBolsterHqStore((s) => s.brainSelected);
  const brainShowHistory = useBolsterHqStore((s) => s.brainShowHistory);
  const connectedRepos = useBolsterHqStore((s) => s.connectedRepos);
  const routines = useBolsterHqStore((s) => s.routines);
  const dashboards = useBolsterHqStore((s) => s.dashboards);
  const activeDashboardId = useBolsterHqStore((s) => s.activeDashboardId);
  const customizingDashboard = useBolsterHqStore((s) => s.customizingDashboard);
  const adTests = useBolsterHqStore((s) => s.adTests);
  const optimizerPlays = useBolsterHqStore((s) => s.optimizerPlays);
  const waiting = useBolsterHqStore((s) => s.outbox.length + s.unsentChanges);
  const isOnline = useBolsterHqStore((s) => s.isOnline);
  const simulateOffline = useBolsterHqStore((s) => s.simulateOffline);
  const lastSyncedAt = useBolsterHqStore((s) => s.lastSyncedAt);
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const meetingRetention = useBolsterHqStore((s) => s.meetingRetention);
  const emailRetention = useBolsterHqStore((s) => s.emailRetention);

  const switchCurrentUser = useBolsterHqStore((s) => s.switchCurrentUser);
  const loginAsUser = useBolsterHqStore((s) => s.loginAsUser);
  const setAccountPassword = useBolsterHqStore((s) => s.setAccountPassword);
  const setAgentHarness = useBolsterHqStore((s) => s.setAgentHarness);
  const toggleAgentPrivate = useBolsterHqStore((s) => s.toggleAgentPrivate);
  const toggleAgentMember = useBolsterHqStore((s) => s.toggleAgentMember);
  const setBrainSelected = useBolsterHqStore((s) => s.setBrainSelected);
  const toggleBrainHistory = useBolsterHqStore((s) => s.toggleBrainHistory);
  const rememberToBrain = useBolsterHqStore((s) => s.rememberToBrain);
  const toggleRepoPrivate = useBolsterHqStore((s) => s.toggleRepoPrivate);
  const toggleRepoMember = useBolsterHqStore((s) => s.toggleRepoMember);
  const toggleRoutine = useBolsterHqStore((s) => s.toggleRoutine);
  const runRoutineNow = useBolsterHqStore((s) => s.runRoutineNow);
  const hydrate = useBolsterHqStore((s) => s.hydrate);
  const [routineRunTick, setRoutineRunTick] = useState(0);
  const setSettingFlag = useBolsterHqStore((s) => s.setSettingFlag);
  const setActiveDashboardId = useBolsterHqStore((s) => s.setActiveDashboardId);
  const toggleCustomizingDashboard = useBolsterHqStore(
    (s) => s.toggleCustomizingDashboard,
  );
  const createDashboardFromTemplate = useBolsterHqStore(
    (s) => s.createDashboardFromTemplate,
  );
  const addWidgetToDashboard = useBolsterHqStore((s) => s.addWidgetToDashboard);
  const removeWidgetFromDashboard = useBolsterHqStore(
    (s) => s.removeWidgetFromDashboard,
  );
  const moveDashboardWidget = useBolsterHqStore((s) => s.moveDashboardWidget);
  const scaleAdWinner = useBolsterHqStore((s) => s.scaleAdWinner);
  const applyOptimizerPlay = useBolsterHqStore((s) => s.applyOptimizerPlay);
  const setSimulateOffline = useBolsterHqStore((s) => s.setSimulateOffline);
  const flushOutbox = useBolsterHqStore((s) => s.flushOutbox);
  const resetWorkspaceData = useBolsterHqStore((s) => s.resetWorkspaceData);
  const initializeRealCompanyWorkspace = useBolsterHqStore(
    (s) => s.initializeRealCompanyWorkspace,
  );
  const setCompanyName = useBolsterHqStore((s) => s.setCompanyName);
  const addPerson = useBolsterHqStore((s) => s.addPerson);
  const removePerson = useBolsterHqStore((s) => s.removePerson);
  const setControlPlaneUrl = useBolsterHqStore((s) => s.setControlPlaneUrl);
  const openSidePanel = useBolsterHqStore((s) => s.openSidePanel);
  const openDm = useBolsterHqStore((s) => s.openDm);

  // Local form states
  const [newBrainTitle, setNewBrainTitle] = useState("");
  const [newBrainRepo, setNewBrainRepo] = useState("repo-brain-pub");
  const [newBrainBody, setNewBrainBody] = useState("");
  const [newDashName, setNewDashName] = useState("");
  const [setupCompanyName, setSetupCompanyName] = useState("Bolster");
  const [setupFounderName, setSetupFounderName] = useState("");
  const [setupFounderEmail, setSetupFounderEmail] = useState("");
  const [setupFounderRole, setSetupFounderRole] = useState("CEO");
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [newMemberRole, setNewMemberRole] = useState("Engineer");
  const [newMemberZone, setNewMemberZone] = useState("Engineering");
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [newAccountPassword, setNewAccountPassword] = useState("");

  const platform = detectRuntimePlatform();
  const authorizedBrainRepoIds = getAuthorizedBrainRepoIds({
    connectedRepos,
    currentUserId,
  });
  const authorizedBrainDocs = Object.values(brainDocs).filter((d) =>
    authorizedBrainRepoIds.includes(d.repoId),
  );
  const activeBrainDoc =
    authorizedBrainDocs.find((d) => d.path === brainSelected) ??
    authorizedBrainDocs[0];

  const activeDashboard =
    dashboards.find((d) => d.id === activeDashboardId) ?? dashboards[0];

  return (
    <div className="h-full overflow-y-auto b-scroll p-5">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* 1. GENERAL */}
        {section === "general" && (
          <>
            <h1 className="b-h text-2xl">General</h1>

            {/* Real Company Setup & SQLite Database Layer */}
            <div className="b-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="b-h text-sm">
                    Relational database & company setup
                  </div>
                  <p
                    className="text-xs mt-0.5"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    {dbStats
                      ? `${dbStats.engine} · ${realtimeConnected ? "Live SSE connected" : "Polling"} · ${serverAuthenticated ? "Bearer auth active" : "Local dev session"} · ${dbStats.tables.users} users · ${dbStats.tables.channels} channels · ${dbStats.tables.messages} messages · ${dbStats.tables.tasks} tasks`
                      : "IndexedDB local cache active · Start backend (`pnpm hq:server` or set DATABASE_URL for Postgres)"}
                  </p>
                </div>
                {isDemoData && (
                  <span
                    className="text-xs px-2 py-0.5 rounded-full font-medium"
                    style={{
                      background: "var(--b-orange-100)",
                      color: "var(--b-orange-900)",
                    }}
                  >
                    Sample data loaded
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1 block">
                  <span style={{ color: "var(--b-pitch-600)" }}>
                    Workspace / company name
                  </span>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="b-input w-full px-2.5 py-1.5 text-xs"
                  />
                </label>
                {dbStats && (
                  <div className="space-y-1">
                    <span style={{ color: "var(--b-pitch-600)" }}>
                      SQLite database path
                    </span>
                    <div
                      className="px-2.5 py-1.5 rounded-(--b-radius) text-xs truncate"
                      style={{
                        background: "var(--b-page)",
                        border: "1px solid var(--b-pitch-200)",
                        fontFamily: "var(--b-font-mono)",
                        color: "var(--b-pitch-600)",
                      }}
                    >
                      {dbStats.dbPath}
                    </div>
                  </div>
                )}
              </div>

              <div
                className="pt-3 space-y-2.5"
                style={{ borderTop: "1px solid var(--b-pitch-200)" }}
              >
                <div className="b-h text-xs">
                  Wipe sample data & initialize your real company in SQLite
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={setupCompanyName}
                    onChange={(e) => setSetupCompanyName(e.target.value)}
                    placeholder="Company name (e.g. Bolster)"
                    className="b-input px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={setupFounderName}
                    onChange={(e) => setSetupFounderName(e.target.value)}
                    placeholder="Your full name"
                    className="b-input px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="email"
                    value={setupFounderEmail}
                    onChange={(e) => setSetupFounderEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="b-input px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={setupFounderRole}
                    onChange={(e) => setSetupFounderRole(e.target.value)}
                    placeholder="Role (e.g. CEO)"
                    className="b-input px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        !setupCompanyName.trim() ||
                        !setupFounderName.trim()
                      ) {
                        return;
                      }
                      void initializeRealCompanyWorkspace({
                        companyName: setupCompanyName,
                        founderName: setupFounderName,
                        founderEmail: setupFounderEmail,
                        founderRole: setupFounderRole,
                      });
                    }}
                    className="b-btn b-btn-bolster"
                  >
                    <FaIcon name="database" className="w-3.5 h-3.5" />
                    <span>Initialize clean company database</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void resetWorkspaceData()}
                    className="b-btn b-btn-ghost"
                  >
                    Reload sample workspace
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="b-card p-5 space-y-3">
                <div className="b-h text-sm">Offline cache & sync engine</div>
                <div
                  className="text-xs space-y-1"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  <div>
                    Runtime:{" "}
                    <strong style={{ color: "var(--b-pitch)" }}>
                      {platform}
                    </strong>
                  </div>
                  <div>
                    Status:{" "}
                    <strong style={{ color: "var(--b-pitch)" }}>
                      {isOnline && !simulateOffline
                        ? "Online · IndexedDB warm"
                        : "Offline · queueing locally"}
                    </strong>
                  </div>
                  <div>
                    Queued outbox items:{" "}
                    <strong style={{ color: "var(--b-pitch)" }}>
                      {waiting}
                    </strong>
                  </div>
                  {lastSyncedAt && (
                    <div>
                      Last persisted:{" "}
                      <strong style={{ color: "var(--b-pitch)" }}>
                        {new Date(lastSyncedAt).toLocaleTimeString()}
                      </strong>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSimulateOffline(!simulateOffline)}
                    className="b-btn b-btn-secondary"
                  >
                    <FaIcon
                      name={simulateOffline ? "wifi" : "wifiOff"}
                      className="w-3.5 h-3.5"
                    />
                    <span>
                      {simulateOffline ? "Go back online" : "Test offline mode"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void flushOutbox()}
                    className="b-btn b-btn-bolster"
                  >
                    <FaIcon name="refresh" className="w-3.5 h-3.5" />
                    <span>Sync now ({waiting})</span>
                  </button>
                </div>
              </div>

              <div className="b-card p-5 space-y-3">
                <div className="b-h text-sm">Control plane & desktop mode</div>
                <label className="block space-y-1 text-xs">
                  <span style={{ color: "var(--b-pitch-600)" }}>
                    Remote sync server URL (defaults to http://127.0.0.1:4152 in
                    dev)
                  </span>
                  <input
                    type="url"
                    value={controlPlaneUrl}
                    onChange={(e) => setControlPlaneUrl(e.target.value)}
                    placeholder="http://127.0.0.1:4152"
                    className="b-input w-full px-2.5 py-1.5 text-xs"
                  />
                </label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {onSwitchToClassicBerd && (
                    <button
                      type="button"
                      onClick={onSwitchToClassicBerd}
                      className="b-btn b-btn-secondary"
                    >
                      Switch to classic view
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {/* 2. MEMBERS & ROLES */}
        {section === "members" && (
          <>
            <div>
              <h1 className="b-h text-2xl">Members & roles</h1>
              <p
                className="text-xs mt-1"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Add or remove real team members persisted in SQLite. Switch
                active session to test public/private isolation across Channels,
                Agents, and Federated Brain repos.
              </p>
            </div>

            {/* Google Workspace SSO (`@bolsterbuilt.com`) */}
            {mayAdmin && <GoogleSsoSettingsPanel />}

            {/* Server-Side Auth & Session Login */}
            <div className="b-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="b-h text-sm">
                  Server-side authentication & RBAC session
                </div>
                <span
                  className="text-xs px-2 py-0.5 rounded-full"
                  style={{
                    background: "var(--b-blueprint-50)",
                    color: "var(--b-blueprint)",
                  }}
                >
                  {serverAuthenticated
                    ? "Verified Bearer session"
                    : "Server RBAC enabled"}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="Email, @handle, or name"
                  className="b-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Password (if configured)"
                  className="b-input px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!loginIdentifier.trim()) return;
                    void loginAsUser(loginIdentifier, loginPassword);
                    setLoginPassword("");
                  }}
                  className="b-btn b-btn-bolster"
                >
                  Sign in as user
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="password"
                  value={newAccountPassword}
                  onChange={(e) => setNewAccountPassword(e.target.value)}
                  placeholder="Set password for active account (min 6 chars)…"
                  className="b-input flex-1 min-w-[220px] px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    void setAccountPassword(currentUserId, newAccountPassword);
                    setNewAccountPassword("");
                  }}
                  className="b-btn b-btn-secondary"
                >
                  Set password
                </button>
              </div>
            </div>

            {/* Real Member Creation Form */}
            <div className="b-card p-5 space-y-3">
              <div className="b-h text-sm">Add team member</div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Full name"
                  className="b-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="email"
                  value={newMemberEmail}
                  onChange={(e) => setNewMemberEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="b-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={newMemberRole}
                  onChange={(e) => setNewMemberRole(e.target.value)}
                  placeholder="Role (e.g. Product Engineer)"
                  className="b-input px-2.5 py-1.5 text-xs"
                />
                <select
                  value={newMemberZone}
                  onChange={(e) => setNewMemberZone(e.target.value)}
                  className="b-input px-2.5 py-1.5 text-xs"
                >
                  <option value="Engineering">Engineering</option>
                  <option value="Design & Brand">Design & Brand</option>
                  <option value="Marketing">Marketing</option>
                  <option value="Leadership">Leadership</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!newMemberName.trim()) return;
                  addPerson({
                    name: newMemberName,
                    email: newMemberEmail,
                    role: newMemberRole,
                    zone: newMemberZone,
                  });
                  setNewMemberName("");
                  setNewMemberEmail("");
                }}
                className="b-btn b-btn-bolster"
              >
                <FaIcon name="userPlus" className="w-3.5 h-3.5" />
                <span>Add member</span>
              </button>
            </div>

            <div
              className="b-card divide-y"
              style={{ borderColor: "var(--b-pitch-200)" }}
            >
              {people.map((p) => {
                const active = p.id === currentUserId;
                return (
                  <div
                    key={p.id}
                    className="p-4 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div
                        className="font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {p.name}{" "}
                        <span style={{ color: "var(--b-pitch-500)" }}>
                          {p.handle}
                          {p.email ? ` · ${p.email}` : ""}
                        </span>
                      </div>
                      <div style={{ color: "var(--b-pitch-500)" }}>
                        {p.role} · {p.zone} · {p.activity}
                      </div>
                      {serverAuthenticated && <MemberPermissions person={p} />}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Nobody signed in can look as someone else, since that would
                          open their private conversations. */}
                      {(active || !serverAuthenticated) && (
                        <button
                          type="button"
                          onClick={() => switchCurrentUser(p.id)}
                          className={`b-btn ${active ? "b-btn-selected" : "b-btn-secondary"}`}
                        >
                          {active ? "Active session" : "View as teammate"}
                        </button>
                      )}
                      {people.length > 1 && mayAdmin && (
                        <button
                          type="button"
                          onClick={() => removePerson(p.id)}
                          className="b-icon-btn b-hover-btn"
                          style={{ color: "var(--b-danger-ink)" }}
                          title={`Remove ${p.name}`}
                          aria-label={`Remove ${p.name}`}
                        >
                          <FaIcon name="trash" className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* 3. AGENTS & HARNESSES */}
        {section === "agents" && (
          <>
            <h1 className="b-h text-2xl">Agents & harnesses</h1>
            <AgentPluginsPanel />
            <OiKitWorkflowPanel />
            {/* Categorized Harness Directory */}
            <div className="b-card p-5 space-y-3">
              <div className="b-h text-sm">Available harnesses by category</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {HARNESS_CATEGORIES.map((cat) => (
                  <div
                    key={cat}
                    className="p-3 rounded-(--b-radius) space-y-2"
                    style={{
                      background: "var(--b-page)",
                      border: "1px solid var(--b-pitch-200)",
                    }}
                  >
                    <div
                      className="text-xs font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {cat}
                    </div>
                    <div className="space-y-1.5">
                      {HARNESS_DIRECTORY.filter((h) => h.category === cat).map(
                        (h) => (
                          <div key={h.name} className="text-xs">
                            <span
                              className="font-medium"
                              style={{ color: "var(--b-blueprint)" }}
                            >
                              {h.name}
                            </span>{" "}
                            <span style={{ color: "var(--b-pitch-600)" }}>
                              — {h.purpose}
                            </span>
                          </div>
                        ),
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Per-Agent Harness Picker + Public/Private Access */}
            <AgentModelsLoader />
            <div className="space-y-2.5">
              {agents.map((a) => (
                <div key={a.id} className="b-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="b-h text-sm">
                          {a.name} ({a.handle})
                        </span>
                        {a.private && (
                          <span
                            className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full"
                            style={{
                              background: "var(--b-cement-200)",
                              color: "var(--b-pitch-600)",
                            }}
                          >
                            <FaIcon name="lock" className="w-3 h-3" /> Private
                          </span>
                        )}
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {a.task}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <AgentModelPicker agentId={a.id} name={a.name} />
                      <select
                        value={a.harness}
                        onChange={(e) => setAgentHarness(a.id, e.target.value)}
                        className="b-input px-2.5 py-1.5 text-xs"
                        aria-label={`Harness for ${a.name}`}
                      >
                        {HARNESS_CATEGORIES.map((cat) => (
                          <optgroup key={cat} label={cat}>
                            {HARNESS_DIRECTORY.filter(
                              (h) => h.category === cat,
                            ).map((h) => (
                              <option key={h.name} value={h.name}>
                                {h.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => toggleAgentPrivate(a.id)}
                        className="b-btn b-btn-secondary"
                      >
                        {a.private ? "Private" : "Public"}
                      </button>
                    </div>
                  </div>

                  <AgentModelNotice agentId={a.id} />
                  {a.private && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span
                        className="text-xs mr-1"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        Allowed members:
                      </span>
                      {people.map((p) => {
                        const allowed = a.memberIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => toggleAgentMember(a.id, p.id)}
                            className={`b-btn py-1 px-2 ${allowed ? "b-btn-selected" : "b-btn-secondary"}`}
                          >
                            {allowed && (
                              <FaIcon name="check" className="w-3 h-3" />
                            )}
                            <span>{p.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {/* 4. COMPANY BRAIN */}
        {section === "brain" && (
          <>
            <div className="flex items-center justify-between gap-2">
              <h1 className="b-h text-2xl">Company brain</h1>
              <button
                type="button"
                onClick={toggleBrainHistory}
                className="b-btn b-btn-secondary"
              >
                {brainShowHistory ? "Hide history" : "Git history"}
              </button>
            </div>

            {/* Quick Remember Form (writes real Markdown + Git commit on desktop, queues offline!) */}
            <div className="b-card p-5 space-y-3">
              <div className="b-h text-sm">Add memory to Federated Brain</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newBrainTitle}
                  onChange={(e) => setNewBrainTitle(e.target.value)}
                  placeholder="Decision or memory title…"
                  className="b-input sm:col-span-2 px-2.5 py-1.5 text-xs"
                />
                <select
                  value={newBrainRepo}
                  onChange={(e) => setNewBrainRepo(e.target.value)}
                  className="b-input px-2.5 py-1.5 text-xs"
                >
                  {connectedRepos
                    .filter(
                      (r) => r.isBrain && authorizedBrainRepoIds.includes(r.id),
                    )
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>
              <textarea
                rows={2}
                value={newBrainBody}
                onChange={(e) => setNewBrainBody(e.target.value)}
                placeholder="Write markdown context, decisions, or notes…"
                className="b-input w-full px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newBrainTitle.trim() || !newBrainBody.trim()) return;
                  const slug = newBrainTitle
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-+|-+$/g, "");
                  void rememberToBrain({
                    repoId: newBrainRepo,
                    path: `decisions/${new Date().toISOString().slice(0, 10)}_${slug || "note"}.md`,
                    title: newBrainTitle.trim(),
                    folder: "Decisions",
                    summary: newBrainBody.trim(),
                  });
                  setNewBrainTitle("");
                  setNewBrainBody("");
                }}
                className="b-btn b-btn-bolster"
              >
                Commit to Brain
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 b-card p-2 space-y-1">
                {authorizedBrainDocs.map((d) => (
                  <button
                    key={d.path}
                    type="button"
                    onClick={() => setBrainSelected(d.path)}
                    className="w-full text-left px-3 py-2 rounded-(--b-radius) text-xs transition"
                    style={
                      activeBrainDoc?.path === d.path
                        ? {
                            background: "var(--b-nav-active-bg)",
                            color: "var(--b-nav-active-fg)",
                          }
                        : { color: "var(--b-pitch)" }
                    }
                  >
                    <div className="font-medium truncate">{d.title}</div>
                    <div className="text-xs opacity-75 truncate">
                      {d.folder} · {d.acl}
                    </div>
                  </button>
                ))}
              </div>
              {activeBrainDoc && (
                <div className="lg:col-span-8 b-card p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="b-h text-base">
                        {activeBrainDoc.title}
                      </div>
                      <div
                        className="text-xs mt-0.5"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {activeBrainDoc.path} · {activeBrainDoc.updated} ·{" "}
                        {activeBrainDoc.acl}
                      </div>
                    </div>
                    {activeBrainDoc.path === "brand/BRAND.md" && (
                      <button
                        type="button"
                        onClick={() => openSidePanel("brand")}
                        className="b-btn b-btn-info-soft"
                      >
                        Open brand panel
                      </button>
                    )}
                  </div>
                  {brainShowHistory && (
                    <div
                      className="p-2.5 rounded-(--b-radius) text-xs"
                      style={{
                        background: "var(--b-page)",
                        fontFamily: "var(--b-font-mono)",
                        color: "var(--b-pitch-600)",
                      }}
                    >
                      {activeBrainDoc.gitCommit}
                    </div>
                  )}
                  <p
                    className="text-sm leading-relaxed"
                    style={{ color: "var(--b-body)" }}
                  >
                    {activeBrainDoc.summary}
                  </p>
                  {activeBrainDoc.blob && (
                    <div
                      className="p-3 rounded-(--b-radius) flex items-center justify-between text-xs"
                      style={{
                        background: "var(--b-page)",
                        border: "1px solid var(--b-pitch-200)",
                      }}
                    >
                      <span>
                        S3 media: <strong>{activeBrainDoc.blob.label}</strong>
                      </span>
                      <span
                        style={{
                          fontFamily: "var(--b-font-mono)",
                          color: "var(--b-blueprint)",
                        }}
                      >
                        brain-blob://{activeBrainDoc.blob.id}
                      </span>
                    </div>
                  )}
                  {activeBrainDoc.decisions.length > 0 && (
                    <div className="space-y-1">
                      <div className="b-h text-xs">Decisions</div>
                      <ul
                        className="list-disc pl-4 space-y-1 text-xs"
                        style={{ color: "var(--b-body)" }}
                      >
                        {activeBrainDoc.decisions.map((d) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
            <BrainSourcesAndMcpPanel />
            <IngestionLivePanel />
          </>
        )}

        {/* 5. REPOS & ARTIFACTS (Composable Dashboards + Pre-Built Ads Optimizer) */}
        {section === "artifacts" && activeDashboard && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="b-h text-2xl">Repos & artifacts</h1>
                <p
                  className="text-xs mt-0.5"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  Composable custom dashboards backed by ad-hoc Git repos and
                  live integration data.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newDashName}
                  onChange={(e) => setNewDashName(e.target.value)}
                  placeholder="New dashboard name…"
                  className="b-input px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    createDashboardFromTemplate("custom", newDashName);
                    setNewDashName("");
                  }}
                  className="b-btn b-btn-secondary"
                >
                  + Blank dashboard
                </button>
                <button
                  type="button"
                  onClick={() => createDashboardFromTemplate("ads")}
                  className="b-btn b-btn-bolster"
                >
                  + Ads & A/B template
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto b-no-scrollbar">
                {dashboards.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setActiveDashboardId(d.id)}
                    className={`b-btn shrink-0 ${d.id === activeDashboard.id ? "b-btn-selected" : "b-btn-secondary"}`}
                  >
                    {d.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openDm("agent:ads-optimizer")}
                  className="b-btn b-btn-secondary"
                >
                  Ask @ads-optimizer
                </button>
                <button
                  type="button"
                  onClick={toggleCustomizingDashboard}
                  className={`b-btn ${customizingDashboard ? "b-btn-selected" : "b-btn-secondary"}`}
                >
                  {customizingDashboard ? "Done customizing" : "Customize"}
                </button>
              </div>
            </div>

            {customizingDashboard && (
              <div className="b-card p-4 flex flex-wrap items-center gap-1.5">
                <span
                  className="text-xs mr-1"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  Add widget:
                </span>
                {(
                  [
                    ["ad-kpis", "Ad KPIs"],
                    ["ab-tests", "A/B tests"],
                    ["optimizer-plays", "Optimizer plays"],
                    ["ad-roas-table", "Platform ROAS"],
                    ["runway-summary", "Runway & AI spend"],
                    ["conversion-funnel", "Conversion funnel"],
                    ["custom-note", "Custom note"],
                  ] as [DashboardWidgetType, string][]
                ).map(([type, title]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() =>
                      addWidgetToDashboard(activeDashboard.id, type, title)
                    }
                    className="b-btn b-btn-secondary py-1 px-2"
                  >
                    <FaIcon name="plus" className="w-3 h-3" />
                    <span>{title}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activeDashboard.widgets.map((w) => (
                <div
                  key={w.id}
                  className={`b-card p-5 space-y-3 ${w.span === 2 ? "md:col-span-2" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="b-h text-sm">{w.title}</div>
                    {customizingDashboard && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            moveDashboardWidget(activeDashboard.id, w.id, -1)
                          }
                          className="b-icon-btn b-icon-btn-sm b-hover-btn"
                          aria-label="Move widget up"
                        >
                          <FaIcon name="arrowUp" className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            moveDashboardWidget(activeDashboard.id, w.id, 1)
                          }
                          className="b-icon-btn b-icon-btn-sm b-hover-btn"
                          aria-label="Move widget down"
                        >
                          <FaIcon name="arrowDown" className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            removeWidgetFromDashboard(activeDashboard.id, w.id)
                          }
                          className="b-icon-btn b-icon-btn-sm b-hover-btn"
                          style={{ color: "var(--b-danger-ink)" }}
                          aria-label="Remove widget"
                        >
                          <FaIcon name="trash" className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {w.type === "ad-kpis" && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        ["Blended ROAS", "4.3x"],
                        ["Attributed sales (30d)", "$142,800"],
                        ["Blended CPA", "$37"],
                        ["Verified conversions", "3,842"],
                      ].map(([lbl, val]) => (
                        <div
                          key={lbl}
                          className="p-3 rounded-(--b-radius)"
                          style={{ background: "var(--b-page)" }}
                        >
                          <div className="b-h text-lg">{val}</div>
                          <div
                            className="text-xs"
                            style={{ color: "var(--b-pitch-500)" }}
                          >
                            {lbl}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {w.type === "ab-tests" && (
                    <div className="space-y-2">
                      {adTests.map((t) => (
                        <div
                          key={t.id}
                          className="p-3 rounded-(--b-radius) flex items-center justify-between gap-2 text-xs"
                          style={{
                            background: "var(--b-page)",
                            border: "1px solid var(--b-pitch-200)",
                          }}
                        >
                          <div className="min-w-0">
                            <div
                              className="font-medium truncate"
                              style={{ color: "var(--b-pitch)" }}
                            >
                              {t.name}
                            </div>
                            <div style={{ color: "var(--b-pitch-500)" }}>
                              {t.platform} · CPA {t.cpa} · ROAS {t.roas} ·{" "}
                              {t.confidence} ({t.lift})
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={t.status === "scaled"}
                            onClick={() => scaleAdWinner(t.id)}
                            className={`b-btn shrink-0 ${t.status === "scaled" ? "b-btn-secondary opacity-70" : "b-btn-bolster"}`}
                          >
                            {t.status === "scaled" ? "Scaled" : "Scale winner"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {w.type === "optimizer-plays" && (
                    <div className="space-y-2">
                      {optimizerPlays.map((p) => (
                        <div
                          key={p.id}
                          className="p-3 rounded-(--b-radius) space-y-1.5 text-xs"
                          style={{
                            background: "var(--b-page)",
                            border: "1px solid var(--b-pitch-200)",
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="font-medium"
                              style={{ color: "var(--b-pitch)" }}
                            >
                              {p.title}
                            </span>
                            <button
                              type="button"
                              disabled={p.applied}
                              onClick={() => applyOptimizerPlay(p.id)}
                              className={`b-btn shrink-0 ${p.applied ? "b-btn-secondary opacity-70" : "b-btn-bolster"}`}
                            >
                              {p.applied ? "Applied" : "Apply play"}
                            </button>
                          </div>
                          <div style={{ color: "var(--b-blueprint)" }}>
                            {p.impact}
                          </div>
                          <p style={{ color: "var(--b-pitch-600)" }}>
                            {p.rationale}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {w.type === "ad-roas-table" && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr
                            style={{
                              borderBottom: "1px solid var(--b-pitch-200)",
                              color: "var(--b-pitch-500)",
                            }}
                          >
                            <th className="py-2 pr-3 font-medium">Platform</th>
                            <th className="py-2 pr-3 font-medium">Spend</th>
                            <th className="py-2 pr-3 font-medium">
                              Attributed sales
                            </th>
                            <th className="py-2 pr-3 font-medium">ROAS</th>
                            <th className="py-2 font-medium">CPA</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[
                            ["Meta Ads", "$18,400", "$86,480", "4.7x", "$34"],
                            ["Google Ads", "$11,200", "$45,920", "4.1x", "$38"],
                            [
                              "LinkedIn Ads",
                              "$3,600",
                              "$10,400",
                              "2.9x",
                              "$64",
                            ],
                          ].map(([plat, spend, sales, roas, cpa]) => (
                            <tr
                              key={plat}
                              style={{
                                borderBottom: "1px solid var(--b-pitch-100)",
                              }}
                            >
                              <td
                                className="py-2 pr-3 font-medium"
                                style={{ color: "var(--b-pitch)" }}
                              >
                                {plat}
                              </td>
                              <td className="py-2 pr-3">{spend}</td>
                              <td className="py-2 pr-3">{sales}</td>
                              <td
                                className="py-2 pr-3"
                                style={{ color: "var(--b-blueprint)" }}
                              >
                                {roas}
                              </td>
                              <td className="py-2">{cpa}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {w.type === "runway-summary" && (
                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div
                        className="p-3 rounded-(--b-radius)"
                        style={{ background: "var(--b-page)" }}
                      >
                        <div className="b-h text-lg">26.4 mo</div>
                        <div style={{ color: "var(--b-pitch-500)" }}>
                          Cash runway
                        </div>
                      </div>
                      <div
                        className="p-3 rounded-(--b-radius)"
                        style={{ background: "var(--b-page)" }}
                      >
                        <div className="b-h text-lg">$3,420 / mo</div>
                        <div style={{ color: "var(--b-pitch-500)" }}>
                          AI subscriptions
                        </div>
                      </div>
                      <div
                        className="p-3 rounded-(--b-radius)"
                        style={{ background: "var(--b-page)" }}
                      >
                        <div className="b-h text-lg">14% under</div>
                        <div style={{ color: "var(--b-pitch-500)" }}>
                          vs $4,000 cap
                        </div>
                      </div>
                    </div>
                  )}

                  {w.type === "conversion-funnel" && (
                    <div className="space-y-2 text-xs">
                      {[
                        ["Ad clicks", "48,200", "100%"],
                        ["Checkout started", "6,840", "14.2%"],
                        ["Annual toggle selected", "4,920", "71.9%"],
                        ["Closed Stripe sales", "3,842", "56.2%"],
                      ].map(([step, count, pct]) => (
                        <div
                          key={step}
                          className="flex items-center justify-between p-2 rounded-(--b-radius)"
                          style={{ background: "var(--b-page)" }}
                        >
                          <span>{step}</span>
                          <span style={{ color: "var(--b-pitch-500)" }}>
                            <strong style={{ color: "var(--b-pitch)" }}>
                              {count}
                            </strong>{" "}
                            ({pct})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {w.type === "custom-note" && (
                    <p
                      className="text-xs"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {w.note ??
                        "Custom dashboard widget ready for agent queries."}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <ArtifactReposLivePanel />
          </>
        )}

        {/* 6. STORAGE & S3 */}
        {section === "storage" && (
          <>
            <h1 className="b-h text-2xl">Storage & S3</h1>
            <div className="b-card p-5 space-y-4 max-w-2xl">
              <div className="b-h text-sm">How long files are kept</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <label className="space-y-1 block">
                  <span style={{ color: "var(--b-pitch-600)" }}>
                    Meeting recording retention
                  </span>
                  <select
                    value={meetingRetention}
                    onChange={(e) =>
                      setSettingFlag(
                        "meetingRetention",
                        e.target.value as RetentionOption,
                      )
                    }
                    className="b-input w-full px-2.5 py-1.5 text-xs"
                  >
                    <option value="never">Never delete (default)</option>
                    <option value="30d">Delete after 30 days</option>
                    <option value="90d">Delete after 90 days</option>
                    <option value="1y">Delete after 1 year</option>
                    <option value="3y">Delete after 3 years</option>
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span style={{ color: "var(--b-pitch-600)" }}>
                    Email ingress archive retention
                  </span>
                  <select
                    value={emailRetention}
                    onChange={(e) =>
                      setSettingFlag(
                        "emailRetention",
                        e.target.value as RetentionOption,
                      )
                    }
                    className="b-input w-full px-2.5 py-1.5 text-xs"
                  >
                    <option value="never">Never delete (default)</option>
                    <option value="30d">Delete after 30 days</option>
                    <option value="90d">Delete after 90 days</option>
                    <option value="1y">Delete after 1 year</option>
                    <option value="3y">Delete after 3 years</option>
                  </select>
                </label>
              </div>
            </div>
            <BlobStoreLivePanel />
          </>
        )}

        {/* 7. REPOSITORIES (Multi-org Git + Federated Brain Repos) */}
        {section === "repos" && (
          <>
            <h1 className="b-h text-2xl">Repositories</h1>
            <GitWorktreesLivePanel />
            <div className="space-y-2.5">
              <div className="b-h text-sm">
                Federated Company Brain repos (isolated server-side by
                permission tier)
              </div>
              {connectedRepos
                .filter((r) => r.isBrain)
                .map((r) => (
                  <div key={r.id} className="b-card p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className="text-xs font-medium"
                            style={{
                              fontFamily: "var(--b-font-mono)",
                              color: "var(--b-pitch)",
                            }}
                          >
                            {r.name}
                          </span>
                          <span
                            className="text-xs px-1.5 py-0.5 rounded-full"
                            style={{
                              background: "var(--b-cement-200)",
                              color: "var(--b-pitch-600)",
                            }}
                          >
                            {r.access}
                          </span>
                        </div>
                        <div
                          className="text-xs mt-0.5"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          {r.role} · Agents: {r.agents} · S3 prefix:{" "}
                          {r.s3Prefix ?? "public/"}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleRepoPrivate(r.id)}
                        className="b-btn b-btn-secondary"
                      >
                        {r.private ? "Private" : "Public"}
                      </button>
                    </div>
                    {r.private && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {people.map((p) => {
                          const has = r.memberIds.includes(p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => toggleRepoMember(r.id, p.id)}
                              className={`b-btn py-1 px-2 ${has ? "b-btn-selected" : "b-btn-secondary"}`}
                            >
                              {has && (
                                <FaIcon name="check" className="w-3 h-3" />
                              )}
                              <span>{p.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
            </div>

            <div className="space-y-2.5">
              <div className="b-h text-sm">Product & infrastructure repos</div>
              <div
                className="b-card divide-y"
                style={{ borderColor: "var(--b-pitch-200)" }}
              >
                {connectedRepos
                  .filter((r) => !r.isBrain)
                  .map((r) => (
                    <div
                      key={r.id}
                      className="p-3.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div
                          className="font-medium"
                          style={{
                            fontFamily: "var(--b-font-mono)",
                            color: "var(--b-pitch)",
                          }}
                        >
                          {r.name}
                        </div>
                        <div style={{ color: "var(--b-pitch-500)" }}>
                          {r.role} · {r.access} · {r.agents}
                        </div>
                      </div>
                      <span style={{ color: "var(--b-pitch-500)" }}>
                        {r.branch}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </>
        )}

        {/* 8. AI MODELS */}
        {section === "subscriptions" && (
          <>
            <h1 className="b-h text-2xl">AI models</h1>
            <ModelsPanel />
            <AiUsageLivePanel />
          </>
        )}

        {/* 9. VAULT & CREDENTIALS */}
        {section === "vault" && (
          <>
            <div>
              <h1 className="b-h text-2xl">Vault & credentials</h1>
              <p
                className="text-xs mt-1"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Zero-context secret injection: agents hold opaque handles only.
                Raw keys and AWS tokens never enter prompts or logs.
              </p>
            </div>
            <VaultPanel />
          </>
        )}

        {/* 10. ROUTINES & CRON */}
        {section === "routines" && (
          <>
            <h1 className="b-h text-2xl">Routines & cron</h1>
            <PageNeeds page="routines" />
            <div
              className="b-card divide-y"
              style={{ borderColor: "var(--b-pitch-200)" }}
            >
              {routines.map((r) => (
                <div
                  key={r.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div
                      className="font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {r.name}
                    </div>
                    <div style={{ color: "var(--b-pitch-500)" }}>
                      {r.cron} · {r.agent} → {r.target} · {r.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const liveRun = await triggerRoutineRun(
                          r.id,
                          controlPlaneUrl,
                        );
                        if (liveRun) {
                          toast.success(
                            `Executed ${liveRun.routineName} (${liveRun.durationMs}ms${liveRun.brainCommit ? ` · git ${liveRun.brainCommit}` : ""})`,
                          );
                          setRoutineRunTick((n) => n + 1);
                          await hydrate();
                        } else {
                          runRoutineNow(r.id);
                        }
                      }}
                      className="b-btn b-btn-secondary"
                    >
                      Run now
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleRoutine(r.id)}
                      className={`b-btn ${r.enabled ? "b-btn-selected" : "b-btn-secondary"}`}
                    >
                      {r.enabled ? "Enabled" : "Paused"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <RoutinesLivePanel refreshToken={routineRunTick} />
          </>
        )}

        {/* 11. DESIGN SYSTEMS */}
        {section === "systems" && (
          <OpensLater>
            <LazySystemsPage systemId={selectedSystemId} inSettings />
          </OpensLater>
        )}

        {/* 12. MODS */}
        {section === "mods" && <ModsSettings />}
      </div>
    </div>
  );
}

const CRAWL_CADENCES = [
  { value: "6h", label: "Every 6 hours" },
  { value: "24h", label: "Daily" },
  { value: "7d", label: "Weekly" },
] as const;

/** Policy-only Brain sources summary, Website crawler, and External MCP server setup.
    Individual app Brain sync toggles live solely in Apps to avoid duplicate controls. */
function BrainSourcesAndMcpPanel() {
  const brainSyncApps = useGovernanceStore((s) => s.brainSyncApps);
  const websites = useGovernanceStore((s) => s.websites);
  const mcpEndpoint = useGovernanceStore((s) => s.mcpEndpoint);
  const addWebsiteSource = useGovernanceStore((s) => s.addWebsiteSource);
  const [siteUrl, setSiteUrl] = useState("");
  const [cadence, setCadence] = useState<string>("6h");

  const snippets = [
    {
      label: "Claude Code",
      code: `claude mcp add bolster-hq --transport http ${mcpEndpoint}`,
    },
    {
      label: "Cursor",
      code: JSON.stringify(
        {
          mcpServers: {
            "bolster-hq": { url: mcpEndpoint },
          },
        },
        null,
        2,
      ),
    },
    {
      label: "Codex",
      code: `codex mcp add bolster-hq --url ${mcpEndpoint}`,
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
      {/* Synced Apps summary + Website crawler */}
      <div className="b-card p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="b-h text-sm">Synced knowledge sources</div>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Manage app connectors in Apps; add public documentation or company
              websites to crawl below.
            </p>
          </div>
          <Btn
            size="sm"
            severity="secondary"
            onClick={() => openAppsMarketplace()}
          >
            Manage in Apps
          </Btn>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {brainSyncApps.length === 0 ? (
            <span style={{ color: "var(--b-pitch-500)" }}>
              No apps synced to Brain yet.
            </span>
          ) : (
            brainSyncApps.map((id) => (
              <Badge key={id} tone="info" icon="brain">
                {id}
              </Badge>
            ))
          )}
        </div>

        <div
          className="pt-3 space-y-2"
          style={{ borderTop: "1px solid var(--b-line-card)" }}
        >
          <div className="font-medium" style={{ color: "var(--b-pitch)" }}>
            Website crawler
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-44">
              <Input
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
                placeholder="https://bolsterbuilt.com/pricing"
              />
            </div>
            <div className="w-36">
              <Choose
                options={CRAWL_CADENCES}
                value={cadence}
                onChange={(v) => setCadence(v ?? "6h")}
                searchable={false}
              />
            </div>
            <Btn
              size="sm"
              severity="bolster"
              disabled={!siteUrl.trim()}
              action={async () => {
                await addWebsiteSource(siteUrl, cadence);
                setSiteUrl("");
              }}
            >
              Add site
            </Btn>
          </div>
          {websites.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {websites.map((w) => (
                <div
                  key={w.id}
                  className="px-2.5 py-1.5 rounded-(--b-radius-control) flex items-center justify-between gap-2"
                  style={{ background: "var(--b-cement-100)" }}
                >
                  <span
                    className="truncate font-mono text-[11px]"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {w.url}
                  </span>
                  <Badge tone="plain">
                    {w.cadence} · {w.pageCount}p
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* External MCP server setup */}
      <div className="b-card p-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="b-h text-sm">External MCP server</div>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Connect external agents (Claude Code, Cursor, Codex) to your
              RBAC-scoped Company Brain, skills, and browser co-browse leases.
            </p>
          </div>
          <Badge tone="info">HTTP MCP</Badge>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={mcpEndpoint}
            aria-label="External MCP endpoint URL"
            className="b-input flex-1 px-2.5 py-1.5 text-xs"
            style={{ fontFamily: "var(--b-font-mono)" }}
          />
          <Btn
            size="sm"
            severity="secondary"
            onClick={() =>
              void copyToClipboard(mcpEndpoint).then((ok) =>
                ok
                  ? toast.success("Copied MCP endpoint")
                  : toast.error("Could not copy"),
              )
            }
          >
            Copy URL
          </Btn>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {snippets.map((snip) => (
            <Btn
              key={snip.label}
              size="sm"
              severity="secondary"
              onClick={() =>
                void copyToClipboard(snip.code).then((ok) =>
                  ok
                    ? toast.success(`Copied ${snip.label} MCP snippet`)
                    : toast.error("Could not copy snippet"),
                )
              }
            >
              <FaIcon name="copy" className="w-3 h-3" />
              Copy {snip.label} config
            </Btn>
          ))}
        </div>
      </div>
    </div>
  );
}
