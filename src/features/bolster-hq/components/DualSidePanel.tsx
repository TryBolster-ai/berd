import { toast } from "sonner";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { SidePanelTab } from "../types";
import { FaIcon } from "./FaIcon";
import { ResizeHandle } from "./ResizeHandle";

const ACCENT_PRESETS = {
  "bolster-yellow": {
    name: "Level Yellow",
    bg: "#fbff00",
    fg: "#1c1a1b",
  },
  "blue-print": {
    name: "Blue Print",
    bg: "#084bff",
    fg: "#ffffff",
  },
  "pitch-black": {
    name: "Pitch Black",
    bg: "#1c1a1b",
    fg: "#ffffff",
  },
  "cement-warm": {
    name: "Warm Cement",
    bg: "#e3d7bb",
    fg: "#1c1a1b",
  },
} as const;

export function DualSidePanel() {
  const sidePanelOpen = useBolsterHqStore((s) => s.sidePanelOpen);
  const sidePanelWidth = useBolsterHqStore((s) => s.sidePanelWidth);
  const sidePanelTabs = useBolsterHqStore((s) => s.sidePanelTabs);
  const activeSideTabId = useBolsterHqStore((s) => s.activeSideTabId);
  const browserMode = useBolsterHqStore((s) => s.browserMode);
  const browserUrl = useBolsterHqStore((s) => s.browserUrl);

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

  if (!sidePanelOpen || sidePanelTabs.length === 0) return null;

  const activeTab: SidePanelTab =
    sidePanelTabs.find((t) => t.id === activeSideTabId) ?? sidePanelTabs[0];

  const accent =
    ACCENT_PRESETS[activeTab.accentKey ?? "bolster-yellow"] ??
    ACCENT_PRESETS["bolster-yellow"];

  const renderTabIcon = (kind: SidePanelTab["kind"]) => {
    if (kind === "design")
      return <FaIcon name="penTool" className="w-3 h-3 shrink-0" />;
    if (kind === "brand")
      return <FaIcon name="palette" className="w-3 h-3 shrink-0" />;
    return <FaIcon name="globe" className="w-3 h-3 shrink-0" />;
  };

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
            <>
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
                      onClick={() => updateActiveDesignTab({ mode: m })}
                      className={`b-btn ${(activeTab.mode ?? "product") === m ? "b-btn-primary" : "b-btn-secondary"}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    toast.success(
                      "Approved design & sent handoff spec to @coder",
                    )
                  }
                  className="b-btn b-btn-bolster"
                >
                  Approve & send to @coder
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  Object.entries(ACCENT_PRESETS) as [
                    keyof typeof ACCENT_PRESETS,
                    (typeof ACCENT_PRESETS)[keyof typeof ACCENT_PRESETS],
                  ][]
                ).map(([key, p]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => updateActiveDesignTab({ accentKey: key })}
                    className="b-btn b-btn-secondary py-1 px-2"
                    style={
                      (activeTab.accentKey ?? "bolster-yellow") === key
                        ? { boxShadow: "var(--b-shadow-yellow)" }
                        : undefined
                    }
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{
                        background: p.bg,
                        border: "1px solid var(--b-pitch-300)",
                      }}
                    />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>

              {(activeTab.mode ?? "product") === "product" ? (
                <div className="b-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="b-h text-sm">
                        {activeTab.subject ?? "Checkout v3"}
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        Live component frame · Synced to Brand tokens
                      </div>
                    </div>
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-[0.2rem]"
                      style={{ background: accent.bg, color: accent.fg }}
                    >
                      Annual · save 20%
                    </span>
                  </div>
                  <div
                    className="rounded-[0.375rem] p-4 space-y-3"
                    style={{
                      background: "var(--b-page)",
                      border: "1px solid var(--b-pitch-200)",
                    }}
                  >
                    <div className="flex items-baseline justify-between">
                      <span className="b-h text-base">Bolster HQ Team</span>
                      <span className="b-h text-lg">$39 / seat</span>
                    </div>
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      Includes Federated Git Brain, unlimited channel agents,
                      zero-context AWS STS vault, and Ad Studio.
                    </p>
                    <button
                      type="button"
                      className="w-full py-2 rounded-[0.2rem] text-xs font-medium"
                      style={{ background: accent.bg, color: accent.fg }}
                    >
                      {activeTab.adCta ?? "Start workspace"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="b-card p-3 space-y-2">
                    <input
                      type="text"
                      value={activeTab.adHeadline ?? ""}
                      onChange={(e) =>
                        updateActiveDesignTab({ adHeadline: e.target.value })
                      }
                      placeholder="Ad headline…"
                      className="b-input w-full px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={activeTab.adCta ?? ""}
                      onChange={(e) =>
                        updateActiveDesignTab({ adCta: e.target.value })
                      }
                      placeholder="CTA button…"
                      className="b-input w-full px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      "Meta 1:1",
                      "LinkedIn 1.91:1",
                      "Reels 9:16",
                      "Search Display",
                    ].map((fmt) => (
                      <div
                        key={fmt}
                        className="rounded-[0.375rem] p-4 flex flex-col justify-between gap-4 min-h-[150px]"
                        style={{
                          background: "#1c1a1b",
                          color: "#f5f2ed",
                          border: "1px solid var(--b-pitch-300)",
                        }}
                      >
                        <span
                          className="text-[11px]"
                          style={{ color: "#a8a1a4" }}
                        >
                          {fmt}
                        </span>
                        <div
                          className="b-h text-sm"
                          style={{ color: "#ffffff" }}
                        >
                          {activeTab.adHeadline ||
                            "Run your entire software company from one harness."}
                        </div>
                        <span
                          className="self-start px-2.5 py-1 rounded-[0.2rem] text-xs font-medium"
                          style={{ background: accent.bg, color: accent.fg }}
                        >
                          {activeTab.adCta || "Start workspace"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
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
                <div className="b-h text-sm">Voice & typography rules</div>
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
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={browserUrl}
                  onChange={(e) => setBrowserUrl(e.target.value)}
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
              <div className="b-card p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="b-h text-sm">Staging checkout session</span>
                  <span style={{ color: "var(--b-blueprint)" }}>
                    Playwright + Stagehand ready
                  </span>
                </div>
                <div
                  className="rounded-[0.3rem] p-4 space-y-2 text-xs"
                  style={{
                    background: "var(--b-page)",
                    border: "1px solid var(--b-pitch-200)",
                  }}
                >
                  <div style={{ color: "var(--b-pitch)" }}>
                    Verified 4/4 staging checkout flows:
                  </div>
                  <ul
                    className="space-y-1 list-disc pl-4"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    <li>Annual toggle defaults to 20% savings</li>
                    <li>Stripe webhook retry idempotency passed</li>
                    <li>Zero console errors or uncaught network failures</li>
                    <li>Trace & screenshot archived to S3</li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    toast.success("Re-ran staging verification suite")
                  }
                  className="b-btn b-btn-secondary"
                >
                  Run staging pass
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
