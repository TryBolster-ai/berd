import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  type AgentPluginInfo,
  cancelOiKitWorkflowApi,
  copyToClipboard,
  decideOiKitApprovalApi,
  discoverMcpToolsApi,
  fetchAgentPluginsApi,
  fetchGoogleSsoConfigApi,
  fetchOiKitWorkflowsApi,
  type GoogleSsoConfig,
  getGoogleSsoStartUrl,
  type McpToolInfo,
  type OiKitWorkflowSession,
  openExternalUrl,
  saveGoogleSsoConfigApi,
  startOiKitWorkflowApi,
} from "../platform/bridge";
import { canUserSeeAgent, useBolsterHqStore } from "../store/useBolsterHqStore";
import {
  type ApprovalTier,
  useGovernanceStore,
} from "../store/useGovernanceStore";
import { Badge, Btn, Switch } from "../ui";
import { FaIcon } from "./FaIcon";

export function GoogleSsoSettingsPanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);

  const [cfg, setCfg] = useState<GoogleSsoConfig | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [domainsText, setDomainsText] = useState("bolsterbuilt.com");
  const [redirectUri, setRedirectUri] = useState("");
  const [autoProvision, setAutoProvision] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadConfig = useCallback(async () => {
    const res = await fetchGoogleSsoConfigApi(controlPlaneUrl);
    if (!res) return;
    setCfg(res);
    setClientId(res.clientId || "");
    setDomainsText((res.allowedDomains || ["bolsterbuilt.com"]).join(", "));
    setRedirectUri(res.redirectUri || "");
    setAutoProvision(res.autoProvision);
  }, [controlPlaneUrl]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    setBusy(true);
    const saved = await saveGoogleSsoConfigApi(
      {
        clientId: clientId.trim(),
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
        allowedDomains: domainsText
          .split(/[,\s]+/)
          .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
          .filter(Boolean),
        autoProvision,
        redirectUri: redirectUri.trim() || undefined,
      },
      controlPlaneUrl,
    );
    setBusy(false);
    if (saved) {
      setCfg(saved);
      setClientSecret("");
      toast.success(
        `Saved Google SSO config (allowed: @${saved.allowedDomains.join(", @")})`,
      );
    } else {
      toast.error("Failed to save Google SSO configuration");
    }
  };

  const handleLaunchGoogleSso = () => {
    if (!cfg?.configured) {
      toast.error(
        "Enter your Google OAuth Client ID and Client Secret below first",
      );
      return;
    }
    const url = getGoogleSsoStartUrl(controlPlaneUrl);
    if (!url) return;
    if (window.__TAURI_INTERNALS__) {
      void openExternalUrl(url);
    } else {
      window.location.href = url;
    }
  };

  return (
    <div className="b-card p-5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="b-h text-sm">
            Google Workspace SSO (@bolsterbuilt.com)
          </div>
          <p className="text-xs mt-0.5" style={{ color: "var(--b-pitch-500)" }}>
            Sign teammates in with their company Google email. Client Secret is
            encrypted inside the AES-256-GCM Zero-Context Vault.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="text-xs px-2 py-0.5 rounded-full font-medium"
            style={{
              background: cfg?.configured
                ? "var(--b-yellow)"
                : "var(--b-cement-200)",
              color: "#1c1a1b",
            }}
          >
            {cfg?.configured ? "SSO Ready" : "Needs Google OAuth keys"}
          </span>
          <button
            type="button"
            onClick={handleLaunchGoogleSso}
            className="b-btn b-btn-bolster"
          >
            <FaIcon name="shield" className="w-3.5 h-3.5" />
            <span>Sign in with Google</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span style={{ color: "var(--b-pitch-600)" }}>
            Google OAuth Client ID
          </span>
          <input
            type="text"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="xxxx.apps.googleusercontent.com"
            className="b-input w-full px-2.5 py-1.5 text-xs"
            style={{ fontFamily: "var(--b-font-mono)" }}
          />
        </label>
        <label className="block space-y-1">
          <span style={{ color: "var(--b-pitch-600)" }}>
            Google OAuth Client Secret{" "}
            {cfg?.hasClientSecret ? "(stored encrypted in Vault)" : ""}
          </span>
          <input
            type="password"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            placeholder={
              cfg?.hasClientSecret
                ? "•••••••••••••••• (leave blank to keep)"
                : "GOCSPX-…"
            }
            className="b-input w-full px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="block space-y-1">
          <span style={{ color: "var(--b-pitch-600)" }}>
            Allowed Google Workspace domains
          </span>
          <input
            type="text"
            value={domainsText}
            onChange={(e) => setDomainsText(e.target.value)}
            placeholder="bolsterbuilt.com"
            className="b-input w-full px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="block space-y-1">
          <span style={{ color: "var(--b-pitch-600)" }}>
            Authorized Redirect URI (paste into Google Cloud Console)
          </span>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={redirectUri}
              onChange={(e) => setRedirectUri(e.target.value)}
              className="b-input flex-1 px-2.5 py-1.5 text-xs"
              style={{ fontFamily: "var(--b-font-mono)" }}
            />
            <button
              type="button"
              onClick={() => {
                void copyToClipboard(redirectUri);
                toast.success("Copied redirect URI");
              }}
              className="b-btn b-btn-secondary"
            >
              Copy
            </button>
          </div>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={autoProvision}
            onChange={(e) => setAutoProvision(e.target.checked)}
          />
          <span style={{ color: "var(--b-pitch-600)" }}>
            Auto-create workspace accounts on first @bolsterbuilt.com sign-in
          </span>
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
          className="b-btn b-btn-primary"
        >
          {busy ? "Saving…" : "Save Google SSO"}
        </button>
      </div>
    </div>
  );
}

export function OiKitWorkflowPanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const agents = useBolsterHqStore((s) => s.agents);
  const channels = useBolsterHqStore((s) => s.channels);
  const hydrate = useBolsterHqStore((s) => s.hydrate);

  const visibleAgents = agents.filter((a) => canUserSeeAgent(a, currentUserId));

  const [workflows, setWorkflows] = useState<OiKitWorkflowSession[]>([]);
  const [rootAgentId, setRootAgentId] = useState(
    visibleAgents[0]?.id ?? "coder",
  );
  const [selectedSubagents, setSelectedSubagents] = useState<string[]>([
    "security",
  ]);
  const [goal, setGoal] = useState("");
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "general");
  const [maxTurns, setMaxTurns] = useState(6);
  const [requireApprovals, setRequireApprovals] = useState(true);
  const [includeBrainCommit, setIncludeBrainCommit] = useState(true);
  const [includeTaskCreate, setIncludeTaskCreate] = useState(false);
  const [postToChannel, setPostToChannel] = useState(true);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const list = await fetchOiKitWorkflowsApi(controlPlaneUrl);
    setWorkflows(list);
  }, [controlPlaneUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleSubagent = (id: string) => {
    setSelectedSubagents((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleLaunch = async () => {
    if (!goal.trim()) {
      toast.error("Enter a workflow goal first");
      return;
    }
    setBusy(true);
    const proposedTools: Array<{
      name: string;
      arguments?: Record<string, unknown>;
    }> = [];
    if (includeBrainCommit) {
      proposedTools.push({
        name: "brain_remember",
        arguments: {
          title: `Workflow: ${goal.trim().slice(0, 48)}`,
          content: `Executed oi-kit workflow for @${rootAgentId}: ${goal.trim()}`,
        },
      });
    }
    if (includeTaskCreate) {
      proposedTools.push({
        name: "create_task",
        arguments: {
          title: `Follow up: ${goal.trim().slice(0, 56)}`,
          channelId,
          assigneeId: currentUserId,
          due: "Today",
        },
      });
    }
    const wf = await startOiKitWorkflowApi(
      {
        agentId: rootAgentId,
        goal: goal.trim(),
        channelId,
        maxTurns,
        requireApprovals,
        subagents: selectedSubagents.filter((id) => id !== rootAgentId),
        proposedTools,
        postToChannel,
      },
      controlPlaneUrl,
    );
    setBusy(false);
    if (wf) {
      setGoal("");
      toast.success(
        wf.status === "waiting_approval"
          ? `oi-kit workflow paused at approval gate (${wf.id})`
          : `oi-kit workflow ${wf.status} (${wf.id})`,
      );
      await refresh();
      if (postToChannel) await hydrate();
    } else {
      toast.error("Failed to launch oi-kit workflow");
    }
  };

  const handleApproval = async (
    sessionId: string,
    approvalId: string,
    decision: "approve" | "deny",
  ) => {
    setBusy(true);
    const updated = await decideOiKitApprovalApi(
      sessionId,
      approvalId,
      decision,
      "",
      controlPlaneUrl,
    );
    setBusy(false);
    if (updated) {
      toast.success(
        decision === "approve"
          ? `Approved & resumed oi-kit session (${updated.status})`
          : `Denied tool call & resumed session (${updated.status})`,
      );
      await refresh();
      await hydrate();
    }
  };

  return (
    <div className="space-y-4">
      <AutonomyPolicyCard />
      <div className="b-card p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="b-h text-sm">
              oi-kit Sub-Agent &amp; Workflow Runtime (Goose StateMachine)
            </div>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Persisted re-entrant state machine with RBAC-scoped sub-agents,
              human approval gates, and turn budgets.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="b-btn b-btn-secondary"
          >
            Refresh
          </button>
        </div>

        {/* Launch Form */}
        <div
          className="p-3 rounded-(--b-radius) space-y-3"
          style={{
            background: "var(--b-page)",
            border: "1px solid var(--b-pitch-200)",
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="space-y-1 block">
              <span style={{ color: "var(--b-pitch-600)" }}>Root agent</span>
              <select
                value={rootAgentId}
                onChange={(e) => setRootAgentId(e.target.value)}
                className="b-input w-full px-2.5 py-1.5 text-xs"
              >
                {visibleAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.handle} ({a.name})
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 block">
              <span style={{ color: "var(--b-pitch-600)" }}>
                Target channel
              </span>
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="b-input w-full px-2.5 py-1.5 text-xs"
              >
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 block">
              <span style={{ color: "var(--b-pitch-600)" }}>
                Turn budget (MaxTurnsOperation)
              </span>
              <input
                type="number"
                min={1}
                max={20}
                value={maxTurns}
                onChange={(e) => setMaxTurns(Number(e.target.value) || 6)}
                className="b-input w-full px-2.5 py-1.5 text-xs"
              />
            </label>
          </div>

          <div className="space-y-1">
            <span style={{ color: "var(--b-pitch-600)" }}>
              Sub-agents to spawn (SubagentOperation — inherits your RBAC)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {visibleAgents
                .filter((a) => a.id !== rootAgentId)
                .map((a) => {
                  const active = selectedSubagents.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => toggleSubagent(a.id)}
                      className={`b-btn ${active ? "b-btn-selected" : "b-btn-secondary"}`}
                    >
                      {active && <FaIcon name="check" className="w-3 h-3" />}
                      <span>{a.handle}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={requireApprovals}
                onChange={(e) => setRequireApprovals(e.target.checked)}
              />
              <span>Pause for approval on mutating tools</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeBrainCommit}
                onChange={(e) => setIncludeBrainCommit(e.target.checked)}
              />
              <span>Commit summary to Brain</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTaskCreate}
                onChange={(e) => setIncludeTaskCreate(e.target.checked)}
              />
              <span>Create follow-up task</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={postToChannel}
                onChange={(e) => setPostToChannel(e.target.checked)}
              />
              <span>Post result to channel</span>
            </label>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleLaunch();
              }}
              placeholder="e.g. Audit Checkout v3 auth flow, check brand tokens, and commit launch checklist"
              className="b-input flex-1 px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={busy || !goal.trim()}
              onClick={() => void handleLaunch()}
              className="b-btn b-btn-bolster"
            >
              {busy ? "Running…" : "Run oi-kit workflow"}
            </button>
          </div>
        </div>

        {/* Persisted Sessions & Pending Approval Gates */}
        {workflows.length > 0 && (
          <div className="space-y-2.5">
            {workflows.slice(0, 8).map((wf) => (
              <div
                key={wf.id}
                className="p-3 rounded-(--b-radius) space-y-2"
                style={{
                  background: "var(--b-page)",
                  border: "1px solid var(--b-pitch-200)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium">@{wf.rootAgentId}</span>
                    <span className="truncate">{wf.goal}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className="px-2 py-0.5 rounded-full text-xs font-medium"
                      style={{
                        background:
                          wf.status === "waiting_approval"
                            ? "var(--b-yellow)"
                            : wf.status === "completed"
                              ? "var(--b-blueprint-50)"
                              : "var(--b-cement-200)",
                        color:
                          wf.status === "completed"
                            ? "var(--b-blueprint)"
                            : "#1c1a1b",
                      }}
                    >
                      {wf.status.replace("_", " ")} · {wf.turnsUsed}/
                      {wf.maxTurns} turns
                    </span>
                    {wf.status === "waiting_approval" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await cancelOiKitWorkflowApi(wf.id, controlPlaneUrl);
                          await refresh();
                        }}
                        className="b-btn b-btn-ghost py-0.5 px-2"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>

                {/* Pending Approval Gate Cards */}
                {wf.approvals
                  .filter((a) => a.status === "pending")
                  .map((appr) => (
                    <div
                      key={appr.id}
                      className="p-2.5 rounded-(--b-radius) flex flex-wrap items-center justify-between gap-2"
                      style={{
                        background: "var(--b-cement-100)",
                        border: "1px solid var(--b-yellow)",
                      }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium">
                          Approval required: <code>{appr.toolName}</code>
                        </div>
                        <div style={{ color: "var(--b-pitch-500)" }}>
                          {appr.reason}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleApproval(wf.id, appr.id, "approve")
                          }
                          className="b-btn b-btn-bolster py-1 px-3"
                        >
                          Approve &amp; resume
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleApproval(wf.id, appr.id, "deny")
                          }
                          className="b-btn b-btn-secondary py-1 px-3"
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  ))}

                {wf.summary && (
                  <p
                    className="text-xs leading-relaxed whitespace-pre-wrap"
                    style={{ color: "var(--b-body)" }}
                  >
                    {wf.summary}
                  </p>
                )}

                {/* Operation Step Trace */}
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {wf.steps.map((st) => (
                    <span
                      key={`${wf.id}-${st.op}-${st.at}-${st.detail}`}
                      title={st.detail}
                      className="px-2 py-0.5 rounded-full text-[10px]"
                      style={{
                        background: "var(--b-cement-100)",
                        color: "var(--b-pitch-600)",
                        fontFamily: "var(--b-font-mono)",
                      }}
                    >
                      {st.op}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const POLICY_TIERS: Array<{
  tier: ApprovalTier;
  title: string;
  desc: string;
  locked?: boolean;
}> = [
  {
    tier: "read",
    title: "Read & draft",
    desc: "Search Brain, inspect dashboards, and prepare drafts.",
  },
  {
    tier: "internal",
    title: "Internal writes",
    desc: "Create tasks, commit Brain memos, and update internal trackers.",
  },
  {
    tier: "external",
    title: "External sends, merges & deletes",
    desc: "Send customer emails, merge PRs, publish ads, or delete records.",
  },
  {
    tier: "financial",
    title: "Payments, refunds & transfers",
    desc: "Always requires human sign-off and bubbles up the Org Chart.",
    locked: true,
  },
];

/** Policy-only Autonomy Ladder & Active Scoped Grants table. Live approval decisions
    live in each person's My day inbox and the quick-approval Notch (⌘⇧Space). */
function AutonomyPolicyCard() {
  const policy = useGovernanceStore((s) => s.policy);
  const grants = useGovernanceStore((s) => s.grants);
  const setTierPolicy = useGovernanceStore((s) => s.setTierPolicy);
  const revokeGrant = useGovernanceStore((s) => s.revokeGrant);
  const switchView = useBolsterHqStore((s) => s.switchView);

  return (
    <div className="b-card p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="b-h text-sm">
            Autonomy approval ladder &amp; scoped grants
          </div>
          <p className="text-xs mt-0.5" style={{ color: "var(--b-pitch-500)" }}>
            Configure workspace guardrails here. Live escalations bubble up the
            Org Chart straight into each person&apos;s My day inbox and the
            quick-approval Notch.
          </p>
        </div>
        <Btn size="sm" severity="secondary" onClick={() => switchView("myday")}>
          Open My day inbox
        </Btn>
      </div>

      <div
        className="rounded-(--b-radius-control) overflow-hidden divide-y divide-(--b-line-card)"
        style={{ border: "1px solid var(--b-line-card)" }}
      >
        {POLICY_TIERS.map((row) => {
          const isAuto = !row.locked && policy[row.tier] === "auto";
          return (
            <div
              key={row.tier}
              className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
              style={{ background: "var(--b-white)" }}
            >
              <div className="min-w-0">
                <div
                  className="font-medium flex items-center gap-1.5"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {row.locked && (
                    <FaIcon
                      name="lock"
                      className="w-3 h-3"
                      style={{ color: "var(--b-danger-ink)" }}
                    />
                  )}
                  <span>{row.title}</span>
                </div>
                <div style={{ color: "var(--b-pitch-500)" }}>{row.desc}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {row.locked ? (
                  <Badge tone="danger" icon="lock">
                    Always ask (locked)
                  </Badge>
                ) : (
                  <>
                    <Badge tone={isAuto ? "success" : "warn"}>
                      {isAuto ? "Auto" : "Ask human"}
                    </Badge>
                    <Switch
                      checked={isAuto}
                      onChange={(checked) =>
                        void setTierPolicy(row.tier, checked ? "auto" : "ask")
                      }
                      aria-label={`Auto-approve ${row.title}`}
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
            Active scoped grants ({grants.length})
          </span>
          <span style={{ color: "var(--b-pitch-500)" }}>
            Created when someone clicks Trust #scope on an approval
          </span>
        </div>
        {grants.length === 0 ? (
          <div
            className="px-3 py-2.5 rounded-(--b-radius-control)"
            style={{
              background: "var(--b-cement-100)",
              color: "var(--b-pitch-500)",
            }}
          >
            No scoped trust grants active yet. Non-financial approvals trusted
            in My day or the Notch appear here and can be revoked anytime.
          </div>
        ) : (
          <div
            className="rounded-(--b-radius-control) overflow-hidden divide-y divide-(--b-line-card)"
            style={{ border: "1px solid var(--b-line-card)" }}
          >
            {grants.map((g) => (
              <div
                key={g.id}
                className="px-3 py-2 flex items-center justify-between gap-2"
                style={{ background: "var(--b-white)" }}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <Badge tone="info">{g.scope}</Badge>
                  <code className="font-mono text-[11px]">{g.toolName}</code>
                  <span style={{ color: "var(--b-pitch-500)" }}>
                    · granted by {g.grantedBy} ·{" "}
                    <span className="tabular-nums">{g.runs} runs</span>
                  </span>
                </div>
                <Btn
                  size="sm"
                  severity="danger"
                  action={() => revokeGrant(g.id)}
                >
                  Revoke
                </Btn>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AgentPluginsPanel() {
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [plugins, setPlugins] = useState<AgentPluginInfo[]>([]);
  const [mcpEndpoint, setMcpEndpoint] = useState("");
  const [totalMcpTools, setTotalMcpTools] = useState(0);
  const [toolQuery, setToolQuery] = useState("");
  const [tools, setTools] = useState<McpToolInfo[]>([]);

  useEffect(() => {
    void fetchAgentPluginsApi(controlPlaneUrl).then((res) => {
      if (!res) return;
      setPlugins(res.plugins);
      setMcpEndpoint(res.mcpEndpoint);
      setTotalMcpTools(res.totalMcpTools);
    });
    void discoverMcpToolsApi("", "", controlPlaneUrl).then((res) => {
      if (res) setTools(res.tools);
    });
  }, [controlPlaneUrl]);

  const handleSearchTools = async (q: string) => {
    setToolQuery(q);
    const res = await discoverMcpToolsApi(q, "", controlPlaneUrl);
    if (res) setTools(res.tools);
  };

  return (
    <div className="b-card p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="b-h text-sm">Agent plugins</div>
          <p className="text-xs mt-0.5" style={{ color: "var(--b-pitch-500)" }}>
            Bundled lean <code>goose-acp</code> (oi-kit) default alongside
            Claude Code &amp; Codex plugins, all sharing Bolster HQ&apos;s
            RBAC-scoped MCP catalog.
          </p>
        </div>
        {mcpEndpoint && (
          <button
            type="button"
            onClick={() => {
              void copyToClipboard(mcpEndpoint);
              toast.success("Copied Bolster HQ MCP endpoint");
            }}
            className="b-btn b-btn-secondary"
          >
            MCP: {mcpEndpoint.replace(/^https?:\/\//, "")} ({totalMcpTools}{" "}
            tools)
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {plugins.map((p) => (
          <div
            key={p.id}
            className="p-3 rounded-(--b-radius) space-y-1.5"
            style={{
              background: "var(--b-page)",
              border: `1px solid ${p.isDefault ? "var(--b-yellow)" : "var(--b-pitch-200)"}`,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium flex items-center gap-1.5">
                <span>{p.name}</span>
                {p.isDefault && (
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-medium"
                    style={{ background: "var(--b-yellow)", color: "#1c1a1b" }}
                  >
                    Default
                  </span>
                )}
              </div>
              <span
                className="px-2 py-0.5 rounded-full text-[10px]"
                style={{
                  background: p.available
                    ? "var(--b-blueprint-50)"
                    : "var(--b-cement-200)",
                  color: p.available
                    ? "var(--b-blueprint)"
                    : "var(--b-pitch-600)",
                }}
              >
                {p.available ? p.transport : "Install external"}
              </span>
            </div>
            <p style={{ color: "var(--b-pitch-500)" }}>{p.description}</p>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {p.modelAgnostic && (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px]"
                  style={{
                    background: "var(--b-cement-100)",
                    color: "var(--b-pitch-600)",
                  }}
                >
                  Model-agnostic
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* The tools that these programs get from HQ */}
      <div
        className="p-3 rounded-(--b-radius) space-y-2"
        style={{
          background: "var(--b-page)",
          border: "1px solid var(--b-pitch-200)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            MCP tools of HQ ({tools.length} of {totalMcpTools})
          </span>
          <input
            type="text"
            value={toolQuery}
            onChange={(e) => void handleSearchTools(e.target.value)}
            placeholder="Query tools (e.g. brain, qa, brand, task)…"
            className="b-input px-2.5 py-1 text-xs w-64"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {tools.map((t) => (
            <span
              key={t.name}
              title={t.description}
              className="px-2 py-0.5 rounded-full text-xs"
              style={{
                background: "var(--b-cement-100)",
                color: "var(--b-pitch)",
                fontFamily: "var(--b-font-mono)",
              }}
            >
              {t.name}{" "}
              <span style={{ color: "var(--b-pitch-500)" }}>
                · {t.category}
              </span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
