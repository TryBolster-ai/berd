import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  approveDesignFrameApi,
  type BrandTokens,
  type BrowserQaRunRecord,
  createDesignFrameApi,
  type DesignFrameRecord,
  fetchBrandTokensApi,
  fetchBrowserQaRuns,
  fetchDesignFrames,
  handoffDesignFrameApi,
  runBrowserQaAuditApi,
  saveBrandTokensApi,
  updateDesignFrameApi,
} from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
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
  const brandTokensVersion = useBolsterHqStore((s) => s.brandTokensVersion);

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

  // Live Git-Backed Brand System Token Editor state
  const [brandTokens, setBrandTokens] = useState<BrandTokens>({
    brandName: "Bolster HQ",
    tagline: "One AI-native operating canvas for the entire company.",
    palette: [
      { name: "Pitch Black", role: "surface-dark", hex: "#1c1a1b" },
      { name: "Level Yellow", role: "accent-primary", hex: "#fbff00" },
      { name: "Warm Cement", role: "surface-warm", hex: "#e3d7bb" },
      { name: "Blue Print", role: "accent-info", hex: "#084bff" },
    ],
    typography: {
      headingFont: "Geist / Inter",
      bodyFont: "Inter / System UI",
      monoFont: "JetBrains Mono",
    },
    voiceRules:
      "Sentence case everywhere. High-contrast monochrome surfaces on warm cement tones with a single Level Yellow accent and Blue Print links.",
    logoBlobUri: "",
    updatedAt: "",
    lastCommit: "",
  });
  const [brandBusy, setBrandBusy] = useState(false);
  const [newSwatchName, setNewSwatchName] = useState("");
  const [newSwatchHex, setNewSwatchHex] = useState("#084bff");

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

  const refreshBrandTokens = useCallback(async () => {
    const tokens = await fetchBrandTokensApi(controlPlaneUrl);
    if (tokens) {
      setBrandTokens(tokens);
    }
  }, [controlPlaneUrl]);

  useEffect(() => {
    if (!sidePanelOpen) return;
    if (activeTab?.kind === "design") {
      void refreshFrames();
    } else if (activeTab?.kind === "browser") {
      void refreshQaRuns();
    } else if (activeTab?.kind === "brand") {
      void brandTokensVersion;
      void refreshBrandTokens();
    }
  }, [
    sidePanelOpen,
    activeTab?.kind,
    brandTokensVersion,
    refreshFrames,
    refreshQaRuns,
    refreshBrandTokens,
  ]);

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
        label="Width of the panel"
        title="Drag to resize side panel (double-click to reset)"
      />
      <aside
        className="fixed inset-0 lg:static z-50 lg:z-auto shrink-0 flex flex-col min-h-0 overflow-hidden"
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
                    className="inline-flex items-center gap-1 pl-1 pr-1 py-1 rounded-(--b-radius) text-xs font-medium shrink-0 max-w-[165px] transition"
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
                      className="b-icon-btn b-icon-btn-sm b-hover-btn opacity-70 hover:opacity-100"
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
              className="w-6 h-6 rounded-(--b-radius) inline-flex items-center justify-center shrink-0 b-hover-btn"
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
              className="b-icon-btn b-hover-btn"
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
                      className={`b-btn ${designMode === m ? "b-btn-selected" : "b-btn-secondary"}`}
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
              <div className="b-card p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {modeFrames.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setSelectedFrameId(f.id);
                        setEditingFrameCode(false);
                      }}
                      className={`b-btn ${activeFrame?.id === f.id ? "b-btn-selected" : "b-btn-secondary"}`}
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
                <div className="b-card p-4 space-y-3">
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
                      className="w-full rounded-(--b-radius)"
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
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="b-h text-sm">Brand system</div>
                  <div style={{ color: "var(--b-pitch-500)" }}>
                    {brandTokens.lastCommit
                      ? `Synced · git ${brandTokens.lastCommit}`
                      : "brand/BRAND.md · Company Brain"}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={brandBusy}
                  onClick={async () => {
                    setBrandBusy(true);
                    const saved = await saveBrandTokensApi(
                      brandTokens,
                      controlPlaneUrl,
                    );
                    setBrandBusy(false);
                    if (saved) {
                      setBrandTokens(saved);
                      toast.success(
                        saved.lastCommit
                          ? `Brand saved & committed (${saved.lastCommit})`
                          : "Brand tokens saved to database",
                      );
                    } else {
                      toast.error("Could not save brand tokens");
                    }
                  }}
                  className="b-btn b-btn-bolster"
                >
                  {brandBusy ? "Committing…" : "Save & commit to Brain"}
                </button>
              </div>

              <div className="b-card p-5 space-y-3">
                <div className="b-h text-sm">Identity</div>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={brandTokens.brandName}
                    onChange={(e) =>
                      setBrandTokens((prev) => ({
                        ...prev,
                        brandName: e.target.value,
                      }))
                    }
                    placeholder="Brand name"
                    className="b-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={brandTokens.tagline}
                    onChange={(e) =>
                      setBrandTokens((prev) => ({
                        ...prev,
                        tagline: e.target.value,
                      }))
                    }
                    placeholder="One-line brand positioning"
                    className="b-input w-full px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="b-card p-5 space-y-3">
                <div className="b-h text-sm">Canonical brand palette</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {brandTokens.palette.map((token, idx) => (
                    <div
                      key={token.role}
                      className="p-2.5 rounded-(--b-radius) flex items-center gap-2.5"
                      style={{
                        background: "var(--b-page)",
                        border: "1px solid var(--b-pitch-200)",
                      }}
                    >
                      <input
                        type="color"
                        value={
                          /^#[0-9a-fA-F]{6}$/.test(token.hex)
                            ? token.hex
                            : "#1c1a1b"
                        }
                        onChange={(e) =>
                          setBrandTokens((prev) => ({
                            ...prev,
                            palette: prev.palette.map((c, i) =>
                              i === idx ? { ...c, hex: e.target.value } : c,
                            ),
                          }))
                        }
                        aria-label={`${token.name} color picker`}
                        className="w-7 h-7 rounded-(--b-radius) shrink-0 cursor-pointer bg-transparent border-0 p-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <input
                          type="text"
                          value={token.name}
                          onChange={(e) =>
                            setBrandTokens((prev) => ({
                              ...prev,
                              palette: prev.palette.map((c, i) =>
                                i === idx ? { ...c, name: e.target.value } : c,
                              ),
                            }))
                          }
                          className="w-full bg-transparent text-xs font-medium focus:outline-none"
                          style={{ color: "var(--b-pitch)" }}
                        />
                        <input
                          type="text"
                          value={token.hex}
                          onChange={(e) =>
                            setBrandTokens((prev) => ({
                              ...prev,
                              palette: prev.palette.map((c, i) =>
                                i === idx ? { ...c, hex: e.target.value } : c,
                              ),
                            }))
                          }
                          className="w-full bg-transparent text-xs focus:outline-none"
                          style={{
                            color: "var(--b-pitch-500)",
                            fontFamily: "var(--b-font-mono)",
                          }}
                        />
                      </div>
                      {brandTokens.palette.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setBrandTokens((prev) => ({
                              ...prev,
                              palette: prev.palette.filter((_, i) => i !== idx),
                            }))
                          }
                          className="b-icon-btn b-icon-btn-sm b-hover-btn"
                          style={{ color: "var(--b-pitch-500)" }}
                          aria-label={`Remove ${token.name}`}
                        >
                          <FaIcon name="x" className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="color"
                    value={newSwatchHex}
                    onChange={(e) => setNewSwatchHex(e.target.value)}
                    aria-label="New swatch color"
                    className="w-7 h-7 rounded-(--b-radius) shrink-0 cursor-pointer bg-transparent border-0 p-0"
                  />
                  <input
                    type="text"
                    value={newSwatchName}
                    onChange={(e) => setNewSwatchName(e.target.value)}
                    placeholder="Add token name (e.g. Signal Green)"
                    className="b-input flex-1 px-2.5 py-1 text-xs"
                  />
                  <button
                    type="button"
                    disabled={!newSwatchName.trim()}
                    onClick={() => {
                      const clean = newSwatchName.trim();
                      if (!clean) return;
                      setBrandTokens((prev) => ({
                        ...prev,
                        palette: [
                          ...prev.palette,
                          {
                            name: clean,
                            role: `custom-${Date.now()}`,
                            hex: newSwatchHex,
                          },
                        ],
                      }));
                      setNewSwatchName("");
                    }}
                    className="b-btn b-btn-secondary"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="b-card p-5 space-y-3">
                <div className="b-h text-sm">Typography</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ["headingFont", "Headings"],
                      ["bodyFont", "Body"],
                      ["monoFont", "Monospace"],
                    ] as const
                  ).map(([field, label]) => (
                    <div key={field} className="space-y-1">
                      <div
                        className="text-xs"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {label}
                      </div>
                      <input
                        type="text"
                        value={brandTokens.typography[field]}
                        onChange={(e) =>
                          setBrandTokens((prev) => ({
                            ...prev,
                            typography: {
                              ...prev.typography,
                              [field]: e.target.value,
                            },
                          }))
                        }
                        className="b-input w-full px-2 py-1 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="b-card p-5 space-y-2">
                <div className="b-h text-sm">Voice &amp; copy rules</div>
                <textarea
                  rows={4}
                  value={brandTokens.voiceRules}
                  onChange={(e) =>
                    setBrandTokens((prev) => ({
                      ...prev,
                      voiceRules: e.target.value,
                    }))
                  }
                  className="b-input w-full p-2.5 text-xs leading-relaxed"
                />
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
                  className={`b-btn ${browserMode === "agent" ? "b-btn-selected" : "b-btn-secondary"}`}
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
                <button
                  type="button"
                  onClick={() => {
                    const target =
                      browserUrl.trim() ||
                      "https://staging.bolster.app/checkout";
                    const pageId = `qa-${activeChannelId || "shared"}`;
                    void useGovernanceStore.getState().attachBrowserSession({
                      pageId,
                      actorId: "qa",
                      actorLabel: "@qa",
                      source: "agent",
                      url: target,
                      step: `Verifying ${target}`,
                    });
                    useGovernanceStore.getState().openBrowserModal(pageId);
                  }}
                  className="b-btn b-btn-info-soft"
                >
                  <FaIcon name="cursor" className="w-3.5 h-3.5" />
                  Co-browse in modal
                </button>
              </div>

              {latestQa && (
                <div className="b-card p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="b-h text-sm truncate">
                      {latestQa.title || latestQa.targetUrl}
                    </div>
                    <span
                      className="px-2 py-0.5 rounded-full font-medium uppercase"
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
                        className="p-2 rounded-(--b-radius) flex items-center justify-between gap-2"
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
