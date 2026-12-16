import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  approveDesignFrameApi,
  type BrowserQaRunRecord,
  createDesignFrameApi,
  type DesignFrameRecord,
  fetchBrowserQaRuns,
  fetchDesignFrames,
  handoffDesignFrameApi,
  runBrowserQaAuditApi,
  updateDesignFrameApi,
} from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SidePanelTab } from "../types";
import { FaIcon } from "./FaIcon";
import { ResizeHandle } from "./ResizeHandle";

export function DualSidePanel() {
  const sidePanelOpen = useBolsterHqStore((s) => s.sidePanelOpen);
  const sidePanelWidth = useBolsterHqStore((s) => s.sidePanelWidth);
  const sidePanelTabs = useBolsterHqStore((s) => s.sidePanelTabs);
  const activeSideTabId = useBolsterHqStore((s) => s.activeSideTabId);
  const browserMode = useBolsterHqStore((s) => s.browserMode);
  const browserUrl = useBolsterHqStore((s) => s.browserUrl);
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const activeChannelId = useBolsterHqStore((s) => s.activeChannelId);

  const selectSideTab = useBolsterHqStore((s) => s.selectSideTab);
  const closeSideTab = useBolsterHqStore((s) => s.closeSideTab);
  const addDesignCanvasTab = useBolsterHqStore((s) => s.addDesignCanvasTab);
  const toggleSidePanel = useBolsterHqStore((s) => s.toggleSidePanel);
  const toggleSidePanelExpand = useBolsterHqStore(
    (s) => s.toggleSidePanelExpand,
  );
  const setSidePanelWidth = useBolsterHqStore((s) => s.setSidePanelWidth);
  const updateActiveDesignTab = useBolsterHqStore(
    (s) => s.updateActiveDesignTab,
  );
  const setBrowserMode = useBolsterHqStore((s) => s.setBrowserMode);
  const setBrowserUrl = useBolsterHqStore((s) => s.setBrowserUrl);
  const hydrate = useBolsterHqStore((s) => s.hydrate);

  // Live Design Canvas DB state
  const [frames, setFrames] = useState<DesignFrameRecord[]>([]);
  const [selectedFrameId, setSelectedFrameId] = useState<string>("");
  const [editingFrameCode, setEditingFrameCode] = useState(false);
  const [frameCodeDraft, setFrameCodeDraft] = useState("");
  const [newFrameName, setNewFrameName] = useState("");
  const [designBusy, setDesignBusy] = useState(false);

  // Live Browser QA Runner state
  const [qaRuns, setQaRuns] = useState<BrowserQaRunRecord[]>([]);
  const [qaBusy, setQaBusy] = useState(false);

  const activeTab: SidePanelTab | undefined =
    sidePanelTabs.find((t) => t.id === activeSideTabId) ?? sidePanelTabs[0];
  const designMode: "product" | "marketing" =
    activeTab?.mode === "marketing" ? "marketing" : "product";

  const refreshFrames = useCallback(async () => {
    const list = await fetchDesignFrames(undefined, controlPlaneUrl);
    setFrames(list);
  }, [controlPlaneUrl]);

  const refreshQaRuns = useCallback(async () => {
    const list = await fetchBrowserQaRuns(controlPlaneUrl);
    setQaRuns(list);
  }, [controlPlaneUrl]);

  useEffect(() => {
    if (!sidePanelOpen) return;
    if (activeTab?.kind === "design") {
      void refreshFrames();
    } else if (activeTab?.kind === "browser") {
      void refreshQaRuns();
    }
  }, [sidePanelOpen, activeTab?.kind, refreshFrames, refreshQaRuns]);

  const modeFrames = frames.filter((f) => f.mode === designMode);
  const activeFrame =
    modeFrames.find((f) => f.id === selectedFrameId) ?? modeFrames[0] ?? null;

  useEffect(() => {
    if (activeFrame) {
      setFrameCodeDraft(activeFrame.codeHtml);
    }
  }, [activeFrame]);

  if (!sidePanelOpen || !activeTab) return null;

  const renderTabIcon = (kind: SidePanelTab["kind"]) => {
    if (kind === "design")
      return <FaIcon name="penTool" className="w-3 h-3 shrink-0" />;
    if (kind === "brand")
      return <FaIcon name="palette" className="w-3 h-3 shrink-0" />;
    return <FaIcon name="globe" className="w-3 h-3 shrink-0" />;
  };

  const handleRunBrowserQa = async (postToChannel: boolean) => {
    const target = browserUrl.trim() || "http://localhost:1520/";
    setQaBusy(true);
    const run = await runBrowserQaAuditApi(
      {
        targetUrl: target,
        channelId: activeChannelId || "q1-checkout-launch",
        agentId: "security",
        postToChannel,
      },
      controlPlaneUrl,
    );
    setQaBusy(false);
    if (run) {
      const passed = run.checks.filter((c) => c.passed).length;
      toast.success(
        `QA ${run.status.toUpperCase()}: ${passed}/${run.checks.length} checks passed (${run.durationMs}ms)`,
      );
      await refreshQaRuns();
      if (postToChannel) await hydrate();
    } else {
      toast.error("Browser QA audit failed — check target URL");
    }
  };

  const latestQa = qaRuns[0] ?? null;

  return (
    <>
      <ResizeHandle
        className="hidden lg:block"
        direction="right"
        getStartWidth={() => sidePanelWidth}
        onResize={setSidePanelWidth}
        onReset={() => setSidePanelWidth(500)}
        title="Drag to resize side panel (double-click to reset)"
      />
      <aside
        className="fixed inset-0 lg:static z-30 lg:z-auto shrink-0 flex flex-col min-h-0 overflow-hidden"
        style={{
          width:
            typeof window !== "undefined" && window.innerWidth >= 1024
              ? `${sidePanelWidth}px`
              : "100%",
          background: "var(--b-page)",
          borderLeft: "1px solid var(--b-cement-300)",
        }}
      >
        {/* Tab Bar */}
        <div
          className="shrink-0 flex items-center justify-between gap-2 px-2.5 py-2"
          style={{
            background: "var(--b-cement-100)",
            borderBottom: "1px solid var(--b-cement-300)",
          }}
        >
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <div className="flex items-center gap-1 overflow-x-auto b-no-scrollbar min-w-0">
              {sidePanelTabs.map((t) => {
                const active = t.id === activeTab.id;
                return (
                  <div
                    key={t.id}
                    className="inline-flex items-center gap-1 pl-1 pr-1 py-1 rounded-[0.25rem] text-xs font-medium shrink-0 max-w-[165px] transition"
                    style={
                      active
                        ? {
                            background: "var(--b-page)",
                            color: "var(--b-pitch)",
                            boxShadow: "inset 0 0 0 1px var(--b-cement-300)",
                          }
                        : { color: "var(--b-pitch-600)" }
                    }
                  >
                    <button
                      type="button"
                      onClick={() => selectSideTab(t.id)}
                      className="inline-flex items-center gap-1.5 px-1.5 py-0.5 min-w-0"
                    >
                      {renderTabIcon(t.kind)}
                      <span className="truncate">{t.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => closeSideTab(t.id)}
                      className="p-0.5 rounded-[0.15rem] opacity-70 hover:opacity-100 b-hover-btn"
                      aria-label={`Close ${t.title}`}
                    >
                      <FaIcon name="x" className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => addDesignCanvasTab("product")}
              className="w-6 h-6 rounded-[0.2rem] inline-flex items-center justify-center shrink-0 b-hover-btn"
              style={{ color: "var(--b-pitch)" }}
              title="Open new Design canvas tab"
              aria-label="Open new Design canvas tab"
            >
              <FaIcon name="plus" className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={toggleSidePanelExpand}
              className="hidden lg:inline-flex b-btn b-btn-ghost px-2 py-1"
            >
              {sidePanelWidth >= 660 ? "Split" : "Expand"}
            </button>
            <button
              type="button"
              onClick={() => toggleSidePanel(false)}
              className="p-1.5 rounded-[0.2rem] b-hover-btn"
              style={{ color: "var(--b-pitch-600)" }}
              aria-label="Close side panel"
            >
              <FaIcon name="x" className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Active Tab Body */}
        <div className="flex-1 overflow-y-auto b-scroll p-4 space-y-4">
          {activeTab.kind === "design" && (
            <div className="space-y-3 text-xs">
              {/* Dual Mode Toggle + Real Handoff */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ["product", "Product UI"],
                      ["marketing", "Marketing ads"],
                    ] as const
                  ).map(([m, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        updateActiveDesignTab({ mode: m });
                        setEditingFrameCode(false);
                      }}
                      className={`b-btn ${designMode === m ? "b-btn-primary" : "b-btn-secondary"}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {activeFrame && (
                  <button
                    type="button"
                    disabled={designBusy}
                    onClick={async () => {
                      setDesignBusy(true);
                      await approveDesignFrameApi(
                        activeFrame.id,
                        controlPlaneUrl,
                      );
                      const handoff = await handoffDesignFrameApi(
                        activeFrame.id,
                        activeChannelId || activeFrame.channelId,
                        controlPlaneUrl,
                      );
                      setDesignBusy(false);
                      if (handoff?.ok) {
                        toast.success(
                          `Approved & handed off (${handoff.brainPath}, git ${handoff.commit}, task ${handoff.task?.id})`,
                        );
                        await refreshFrames();
                        await hydrate();
                      } else {
                        toast.error("Handoff failed");
                      }
                    }}
                    className="b-btn b-btn-bolster"
                  >
                    {designMode === "marketing"
                      ? "Approve & send to @ads-optimizer"
                      : "Approve & send to @coder"}
                  </button>
                )}
              </div>

              {/* Frame Selector + New Frame */}
              <div className="b-card p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {modeFrames.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setSelectedFrameId(f.id);
                        setEditingFrameCode(false);
                      }}
                      className={`b-btn ${activeFrame?.id === f.id ? "b-btn-primary" : "b-btn-secondary"}`}
                    >
                      {f.name}
                      {f.approved ? " · Approved" : ""}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newFrameName}
                    onChange={(e) => setNewFrameName(e.target.value)}
                    placeholder={`New ${designMode === "marketing" ? "ad creative" : "UI"} frame name…`}
                    className="b-input flex-1 px-2.5 py-1 text-xs"
                  />
                  <button
                    type="button"
                    disabled={designBusy || !newFrameName.trim()}
                    onClick={async () => {
                      setDesignBusy(true);
                      const created = await createDesignFrameApi(
                        {
                          name: newFrameName.trim(),
                          mode: designMode,
                          channelId: activeChannelId || "q1-checkout-launch",
                        },
                        controlPlaneUrl,
                      );
                      setDesignBusy(false);
                      if (created) {
                        setNewFrameName("");
                        setSelectedFrameId(created.id);
                        toast.success(`Created frame "${created.name}"`);
                        await refreshFrames();
                      }
                    }}
                    className="b-btn b-btn-secondary"
                  >
                    Add frame
                  </button>
                </div>
              </div>

              {/* Active Persistent Frame Preview / Live Code Editor */}
              {activeFrame && (
                <div className="b-card p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="b-h text-sm">{activeFrame.name}</div>
                      <div style={{ color: "var(--b-pitch-500)" }}>
                        {activeFrame.width}×{activeFrame.height}px ·{" "}
                        {activeFrame.approved
                          ? `Approved by ${activeFrame.approvedBy || "team"}`
                          : "Draft · synced to SQL"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingFrameCode((v) => !v)}
                      className="b-btn b-btn-secondary"
                    >
                      {editingFrameCode ? "Preview" : "Edit code"}
                    </button>
                  </div>

                  {editingFrameCode ? (
                    <div className="space-y-2">
                      <textarea
                        rows={12}
                        value={frameCodeDraft}
                        onChange={(e) => setFrameCodeDraft(e.target.value)}
                        className="b-input w-full p-2 text-xs"
                        style={{ fontFamily: "var(--b-font-mono)" }}
                      />
                      <button
                        type="button"
                        disabled={designBusy}
                        onClick={async () => {
                          setDesignBusy(true);
                          await updateDesignFrameApi(
                            activeFrame.id,
                            { codeHtml: frameCodeDraft },
                            controlPlaneUrl,
                          );
                          setDesignBusy(false);
                          setEditingFrameCode(false);
                          toast.success("Saved frame to database");
                          await refreshFrames();
                        }}
                        className="b-btn b-btn-bolster"
                      >
                        Save frame
                      </button>
                    </div>
                  ) : (
                    <iframe
                      title={activeFrame.name}
                      srcDoc={activeFrame.codeHtml}
                      sandbox="allow-scripts"
                      className="w-full rounded-[0.3rem]"
                      style={{
                        height: "360px",
                        border: "1px solid var(--b-pitch-200)",
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab.kind === "brand" && (
            <div className="space-y-4">
              <div className="b-card p-4 space-y-3">
                <div className="b-h text-sm">Canonical brand palette</div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  {[
                    ["Pitch Black", "#1c1a1b"],
                    ["Level Yellow", "#fbff00"],
                    ["Warm Cement", "#e3d7bb"],
                    ["Blue Print", "#084bff"],
                  ].map(([name, hex]) => (
                    <div
                      key={name}
                      className="p-2.5 rounded-[0.25rem] flex items-center gap-2.5"
                      style={{
                        background: "var(--b-page)",
                        border: "1px solid var(--b-pitch-200)",
                      }}
                    >
                      <span
                        className="w-6 h-6 rounded-[0.2rem] shrink-0"
                        style={{
                          background: hex,
                          border: "1px solid var(--b-pitch-300)",
                        }}
                      />
                      <div>
                        <div
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {name}
                        </div>
                        <div
                          className="text-[11px]"
                          style={{
                            color: "var(--b-pitch-500)",
                            fontFamily: "var(--b-font-mono)",
                          }}
                        >
                          {hex}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="b-card p-4 space-y-2">
                <div className="b-h text-sm">Voice &amp; typography rules</div>
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: "var(--b-body)" }}
                >
                  Sentence case everywhere. High-contrast monochrome surfaces on
                  warm cement tones with a single Level Yellow accent and Blue
                  Print links. Every design canvas and ad studio tab pulls
                  automatically from brand/tokens.json.
                </p>
              </div>
            </div>
          )}

          {activeTab.kind === "browser" && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={browserUrl}
                  onChange={(e) => setBrowserUrl(e.target.value)}
                  placeholder="http://localhost:1520/ or https://staging.example.com"
                  className="b-input flex-1 px-2.5 py-1.5 text-xs"
                  style={{ fontFamily: "var(--b-font-mono)" }}
                />
                <button
                  type="button"
                  onClick={() =>
                    setBrowserMode(browserMode === "agent" ? "manual" : "agent")
                  }
                  className={`b-btn ${browserMode === "agent" ? "b-btn-bolster" : "b-btn-secondary"}`}
                >
                  {browserMode === "agent" ? "Agent control" : "Manual control"}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={qaBusy}
                  onClick={() => void handleRunBrowserQa(false)}
                  className="b-btn b-btn-bolster"
                >
                  {qaBusy ? "Running QA…" : "Run live QA audit"}
                </button>
                <button
                  type="button"
                  disabled={qaBusy}
                  onClick={() => void handleRunBrowserQa(true)}
                  className="b-btn b-btn-secondary"
                >
                  Run &amp; post to channel
                </button>
              </div>

              {latestQa && (
                <div className="b-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="b-h text-sm truncate">
                      {latestQa.title || latestQa.targetUrl}
                    </div>
                    <span
                      className="px-2 py-0.5 rounded-[0.2rem] font-medium uppercase"
                      style={{
                        background:
                          latestQa.status === "pass"
                            ? "var(--b-yellow)"
                            : "var(--b-cement-200)",
                        color: "#1c1a1b",
                      }}
                    >
                      {latestQa.status} · HTTP {latestQa.httpStatus ?? "ERR"} ·{" "}
                      {latestQa.durationMs}ms
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {latestQa.checks.map((chk) => (
                      <div
                        key={chk.name}
                        className="p-2 rounded-[0.25rem] flex items-center justify-between gap-2"
                        style={{
                          background: "var(--b-page)",
                          border: "1px solid var(--b-pitch-200)",
                        }}
                      >
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {chk.passed ? "PASS" : "WARN"} · {chk.name}
                        </span>
                        <span
                          className="truncate"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          {chk.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {qaRuns.length > 1 && (
                <div
                  className="b-card divide-y"
                  style={{ borderColor: "var(--b-pitch-200)" }}
                >
                  <div className="px-3 py-2 b-eyebrow">Recent QA runs</div>
                  {qaRuns.slice(1, 6).map((r) => (
                    <div
                      key={r.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span
                        className="truncate"
                        style={{ fontFamily: "var(--b-font-mono)" }}
                      >
                        {r.targetUrl}
                      </span>
                      <span style={{ color: "var(--b-pitch-500)" }}>
                        {r.status.toUpperCase()} · {r.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
