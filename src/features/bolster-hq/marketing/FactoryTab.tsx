import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { copyToClipboard } from "../platform/bridge";
import { Badge, Btn, Checkbox, Choose, Input, Textarea } from "../ui";
import { InlineCreativeStudio } from "./InlineCreativeStudio";
import {
  AD_PLATFORMS,
  type AdCreative,
  type AdPlatformId,
  type CreativeStage,
  type MarketingHub,
  PLATFORM_BY_ID,
} from "./types";
import {
  marketingApi,
  resolveMarketingPublicUrl,
  useMarketing,
} from "./useMarketing";

type TriageQueueId =
  | "all"
  | "winners"
  | "live"
  | "qa_prod"
  | "swap_hook"
  | "brief"
  | "swipes";

const STAGE_GROUPS: ReadonlyArray<{
  id: string;
  label: string;
  dot: string;
  stages: readonly CreativeStage[];
}> = [
  { id: "winners", label: "Winners", dot: "#16a34a", stages: ["winner"] },
  { id: "live", label: "Live testing", dot: "#2b6bff", stages: ["live"] },
  {
    id: "produce",
    label: "Produce & QA",
    dot: "#d97706",
    stages: ["produce", "edit", "qa"],
  },
  {
    id: "brief",
    label: "Brief & script",
    dot: "#8a8285",
    stages: ["brief", "script"],
  },
];

function isHiddenGem(c: AdCreative) {
  return (
    c.stage === "live" &&
    c.metrics.hookRate > 0 &&
    c.metrics.hookRate < 25 &&
    c.metrics.holdRate >= 42
  );
}

function variantCountOf(c: AdCreative) {
  return Math.max(1, c.hooks.length) * Math.max(1, c.ratios.length);
}

function MiniPoster({ creative }: { creative: AdCreative }) {
  const accent =
    PLATFORM_BY_ID[creative.platforms[0] ?? "meta"]?.accent ?? "#2b6bff";
  if (creative.media?.url) {
    const src = resolveMarketingPublicUrl(creative.media.url);
    return (
      <div
        className="w-9 h-11 rounded-(--b-radius-control) overflow-hidden shrink-0"
        style={{
          background: "var(--b-cement-200)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        {creative.media.kind === "video" ? (
          <video
            src={src}
            muted
            playsInline
            preload="metadata"
            className="w-full h-full object-cover"
          />
        ) : (
          <img src={src} alt="" className="w-full h-full object-cover" />
        )}
      </div>
    );
  }
  return (
    <div
      className="w-9 h-11 rounded-(--b-radius-control) shrink-0 flex flex-col items-center justify-center text-[10px] font-medium tabular-nums"
      style={{
        background: `linear-gradient(150deg, ${accent}28 0%, var(--b-cement-100) 100%)`,
        border: "1px solid var(--b-line-card)",
        color: "var(--b-pitch)",
      }}
    >
      <span>{creative.ratios[0] ?? "9:16"}</span>
    </div>
  );
}

/**
 * 500-Ads/Month High-Volume Factory (Option 2 · Inline Studio Split):
 * - Single top Smart Triage + Factory Pulse bar (zero duplicate + New ad CTA)
 * - Left Linear-style grouped rail with Concept variant counts, creator/search filter,
 *   18px bulk select, and Superhuman keyboard triage (↑/↓ navigate, A approve, X kill)
 * - Right always-live Inline Creative Studio (zero modal open/close bounce)
 */
export function FactoryTab({
  hub,
  selectedCreativeId,
  onSelectCreativeId,
}: {
  hub: MarketingHub;
  selectedCreativeId: string | null;
  onSelectCreativeId: (id: string | null) => void;
}) {
  const [queue, setQueue] = useState<TriageQueueId>("all");
  const [platformFilter, setPlatformFilter] = useState<AdPlatformId | "all">(
    "all",
  );
  const [creatorFilter, setCreatorFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showKilled, setShowKilled] = useState(false);

  // Swipe / Objection mode state
  const [swipeUrl, setSwipeUrl] = useState("");
  const [addingSwipe, setAddingSwipe] = useState(false);
  const [addingObjection, setAddingObjection] = useState(false);
  const [showExtension, setShowExtension] = useState(false);

  // Factory Pulse metrics (total modular variants + win rate)
  const pulse = useMemo(() => {
    const active = hub.creatives.filter((c) => c.stage !== "killed");
    const totalVariants = active.reduce((s, c) => s + variantCountOf(c), 0);
    const measured = hub.creatives.filter(
      (c) => c.stage === "live" || c.stage === "winner" || c.stage === "killed",
    );
    const winners = measured.filter(
      (c) => c.stage === "winner" || c.metrics.roas >= hub.targetRoas,
    ).length;
    const winRate = measured.length
      ? Math.round((winners / measured.length) * 100)
      : 0;
    const counts = {
      all: active.length,
      winners: active.filter((c) => c.stage === "winner").length,
      live: active.filter((c) => c.stage === "live").length,
      qa_prod: active.filter((c) => ["produce", "edit", "qa"].includes(c.stage))
        .length,
      swap_hook: active.filter(isHiddenGem).length,
      brief: active.filter((c) => ["brief", "script"].includes(c.stage)).length,
    };
    return { totalVariants, winRate, counts };
  }, [hub.creatives, hub.targetRoas]);

  const creatorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of hub.creatives) {
      if (c.creator && c.creator !== "Unassigned") set.add(c.creator);
    }
    return [
      { value: "all", label: "All creators" },
      ...Array.from(set).map((name) => ({ value: name, label: name })),
    ];
  }, [hub.creatives]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hub.creatives.filter((c) => {
      if (platformFilter !== "all" && !c.platforms.includes(platformFilter)) {
        return false;
      }
      if (creatorFilter !== "all" && c.creator !== creatorFilter) return false;
      if (
        q &&
        !`${c.code} ${c.title} ${c.angle} ${c.creator}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      if (queue === "winners") return c.stage === "winner";
      if (queue === "live") return c.stage === "live";
      if (queue === "qa_prod") {
        return ["produce", "edit", "qa"].includes(c.stage);
      }
      if (queue === "swap_hook") return isHiddenGem(c);
      if (queue === "brief") return ["brief", "script"].includes(c.stage);
      return true;
    });
  }, [hub.creatives, platformFilter, creatorFilter, search, queue]);

  const orderedActive = useMemo(() => {
    const list: AdCreative[] = [];
    for (const g of STAGE_GROUPS) {
      for (const c of filtered) {
        if (g.stages.includes(c.stage)) list.push(c);
      }
    }
    return list;
  }, [filtered]);

  const killed = useMemo(
    () => filtered.filter((c) => c.stage === "killed"),
    [filtered],
  );

  // Ensure a valid creative is always selected in the inline studio
  const activeCreative = useMemo(() => {
    if (selectedCreativeId) {
      const exact = hub.creatives.find((c) => c.id === selectedCreativeId);
      if (exact) return exact;
    }
    return orderedActive[0] ?? hub.creatives[0] ?? null;
  }, [selectedCreativeId, hub.creatives, orderedActive]);

  // Superhuman rapid keyboard triage (↑/↓ navigate, A approve, X kill)
  useEffect(() => {
    if (queue === "swipes" || orderedActive.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement?.tagName ?? "";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      const curIdx = activeCreative
        ? orderedActive.findIndex((c) => c.id === activeCreative.id)
        : 0;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const next = orderedActive[(curIdx + 1) % orderedActive.length];
        if (next) onSelectCreativeId(next.id);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const prev =
          orderedActive[
            (curIdx - 1 + orderedActive.length) % orderedActive.length
          ];
        if (prev) onSelectCreativeId(prev.id);
      } else if (e.key === "a" && activeCreative) {
        e.preventDefault();
        void marketingApi.bulkCreatives(hub.id, [activeCreative.id], "approve");
      } else if (e.key === "x" && activeCreative) {
        e.preventDefault();
        void marketingApi.bulkCreatives(hub.id, [activeCreative.id], "kill");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [queue, orderedActive, activeCreative, hub.id, onSelectCreativeId]);

  const toggleSelect = (id: string, checked: boolean) =>
    setSelectedIds((prev) =>
      checked
        ? Array.from(new Set([...prev, id]))
        : prev.filter((x) => x !== id),
    );

  return (
    <div className="flex-1 min-h-0 flex flex-col relative">
      {/* Single Clean Smart Triage + Factory Pulse Bar (Zero duplicate + New ad CTA) */}
      <div
        className="px-4 sm:px-6 min-h-11 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex flex-wrap items-center gap-1 text-xs">
          {(
            [
              ["all", `All (${pulse.counts.all})`],
              ["winners", `Winners (${pulse.counts.winners})`],
              ["live", `Live (${pulse.counts.live})`],
              ["qa_prod", `Produce & QA (${pulse.counts.qa_prod})`],
              ...(pulse.counts.swap_hook > 0
                ? ([
                    ["swap_hook", `Swap hook (${pulse.counts.swap_hook})`],
                  ] as const)
                : []),
              ["brief", `Brief (${pulse.counts.brief})`],
              [
                "swipes",
                `Swipes (${hub.swipes.length + hub.objections.length})`,
              ],
            ] as const
          ).map(([id, label]) => {
            const on = queue === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setQueue(id)}
                className="px-2.5 py-1 rounded-full font-medium tabular-nums transition"
                style={
                  on
                    ? {
                        background: "var(--b-cement-200)",
                        color: "var(--b-pitch)",
                      }
                    : { color: "var(--b-pitch-600)" }
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div
            className="hidden md:flex items-center gap-2 text-[11px] tabular-nums pr-2"
            style={{
              color: "var(--b-pitch-500)",
              borderRight: "1px solid var(--b-line-card)",
            }}
          >
            <span>{pulse.totalVariants} variants</span>
            <span>·</span>
            <span style={{ color: "var(--b-success-ink)" }}>
              {pulse.winRate}% hit rate
            </span>
          </div>

          {queue !== "swipes" ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPlatformFilter("all")}
                className="px-2 py-0.5 rounded-full text-[11px] font-medium transition"
                style={
                  platformFilter === "all"
                    ? { background: "var(--b-pitch)", color: "var(--b-white)" }
                    : {
                        background: "var(--b-cement-100)",
                        color: "var(--b-pitch-600)",
                      }
                }
              >
                All
              </button>
              {AD_PLATFORMS.slice(0, 5).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatformFilter(p.id)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium transition"
                  style={
                    platformFilter === p.id
                      ? { background: p.accent, color: "#fff" }
                      : {
                          background: "var(--b-cement-100)",
                          color: "var(--b-pitch-600)",
                        }
                  }
                >
                  {p.short}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Btn
                size="sm"
                severity="secondary"
                icon="plus"
                onClick={() => setAddingObjection(true)}
              >
                Objection
              </Btn>
              <Btn
                size="sm"
                severity="secondary"
                icon="plus"
                onClick={() => setAddingSwipe(true)}
              >
                Manual swipe
              </Btn>
            </div>
          )}
        </div>
      </div>

      {/* Main Stage: Inline Studio Split OR Swipes & Objections */}
      {queue === "swipes" ? (
        <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-4">
          <div className="b-card p-3 flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-56">
              <Input
                value={swipeUrl}
                onChange={(e) => setSwipeUrl(e.target.value)}
                placeholder="Paste Meta Ad Library, TikTok Creative Center, YouTube, or X ad URL…"
                className="w-full"
              />
            </div>
            <Btn
              size="sm"
              severity="bolster"
              disabled={!swipeUrl.trim()}
              action={async () => {
                await marketingApi.importSwipeUrl(hub.id, swipeUrl.trim());
                setSwipeUrl("");
              }}
            >
              Import ad
            </Btn>
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => setShowExtension(true)}
            >
              <FaIcon name="plug" className="w-3 h-3" />
              Chrome extension
            </Btn>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-7 space-y-2.5">
              <h2
                className="text-sm font-medium px-1"
                style={{ color: "var(--b-pitch)" }}
              >
                Swipe file ({hub.swipes.length})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {hub.swipes.map((sw) => {
                  const meta = PLATFORM_BY_ID[sw.platform];
                  const days = sw.daysActive ?? sw.daysRunning ?? 14;
                  return (
                    <div key={sw.id} className="b-card p-3 space-y-2">
                      {sw.thumbnail && (
                        <img
                          src={sw.thumbnail}
                          alt={sw.brand}
                          className="w-full h-24 object-cover rounded-(--b-radius-control)"
                        />
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ background: meta?.accent ?? "#2b6bff" }}
                          />
                          <span
                            className="text-xs font-medium truncate"
                            style={{ color: "var(--b-pitch)" }}
                          >
                            {sw.brand}
                          </span>
                        </div>
                        <Badge tone={days >= 45 ? "success" : "plain"}>
                          {days}d live
                        </Badge>
                      </div>
                      <div
                        className="text-xs font-medium line-clamp-2"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        “{sw.hookText}”
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span
                          className="text-[11px] truncate"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          {sw.angle}
                        </span>
                        <Btn
                          size="sm"
                          severity="info"
                          action={async () => {
                            await marketingApi.swipeToBrief(hub.id, sw.id);
                            setQueue("all");
                          }}
                        >
                          → Brief
                        </Btn>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-5 space-y-2.5">
              <h2
                className="text-sm font-medium px-1"
                style={{ color: "var(--b-pitch)" }}
              >
                Buyer objections ({hub.objections.length})
              </h2>
              <div className="space-y-2">
                {hub.objections.map((obj) => (
                  <div
                    key={obj.id}
                    className="b-card p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Badge tone="warn">{obj.bucket}</Badge>
                        <span
                          className="text-[11px] tabular-nums"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          {obj.frequency}× · {obj.source}
                        </span>
                      </div>
                      <div
                        className="text-xs font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        “{obj.quote}”
                      </div>
                    </div>
                    <Btn
                      size="sm"
                      severity="secondary"
                      action={async () => {
                        await marketingApi.objectionToBrief(hub.id, obj.id);
                        setQueue("all");
                      }}
                    >
                      → Brief
                    </Btn>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* LEFT RAIL: Compact Linear-Style Grouped List */}
          <aside
            className="w-full lg:w-[330px] xl:w-[360px] shrink-0 flex flex-col min-h-0 max-h-72 lg:max-h-none"
            style={{
              background: "var(--b-cement-100)",
              borderRight: "1px solid var(--b-line-card)",
            }}
          >
            {/* Compact Search + Creator Pipeline Filter */}
            <div
              className="p-2.5 flex items-center gap-1.5 shrink-0"
              style={{ borderBottom: "1px solid var(--b-line-card)" }}
            >
              <div className="flex-1 min-w-0">
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ads…"
                  className="w-full"
                />
              </div>
              <div className="w-32 shrink-0">
                <Choose
                  value={creatorFilter}
                  onChange={(v) => setCreatorFilter(String(v))}
                  options={creatorOptions}
                />
              </div>
            </div>

            {/* Grouped Creative Rows */}
            <div className="flex-1 overflow-y-auto b-scroll p-2 space-y-3 pb-16">
              {STAGE_GROUPS.map((group) => {
                const items = filtered.filter((c) =>
                  group.stages.includes(c.stage),
                );
                if (items.length === 0) return null;
                return (
                  <div key={group.id} className="space-y-0.5">
                    <div
                      className="px-2 py-1 flex items-center justify-between text-[11px] font-medium"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: group.dot }}
                        />
                        {group.label}
                      </span>
                      <span className="tabular-nums">{items.length}</span>
                    </div>

                    {items.map((c) => {
                      const active = activeCreative?.id === c.id;
                      const checked = selectedIds.includes(c.id);
                      const gem = isHiddenGem(c);
                      const fatigued =
                        c.stage === "live" && c.metrics.frequency >= 3.2;
                      const variants = variantCountOf(c);
                      const doneShots = c.shots.filter((s) => s.done).length;
                      return (
                        <div
                          key={c.id}
                          className="group rounded-(--b-radius) px-2 py-1.5 flex items-center gap-2 transition"
                          style={{
                            background: active
                              ? "var(--b-white)"
                              : checked
                                ? "var(--b-selected-bg)"
                                : "transparent",
                            border: active
                              ? "1px solid var(--b-blueprint-400)"
                              : "1px solid transparent",
                          }}
                        >
                          <div
                            className={cn(
                              "shrink-0 transition-opacity",
                              checked || selectedIds.length > 0
                                ? "opacity-100"
                                : "opacity-35 group-hover:opacity-100",
                            )}
                          >
                            <Checkbox
                              checked={checked}
                              onChange={(v) => toggleSelect(c.id, v)}
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => onSelectCreativeId(c.id)}
                            className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                          >
                            <MiniPoster creative={c} />

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-1.5 text-xs">
                                <span
                                  className="font-medium truncate"
                                  style={{ color: "var(--b-pitch)" }}
                                >
                                  {c.title}
                                </span>
                                {c.metrics.roas > 0 ? (
                                  <span
                                    className="font-medium tabular-nums shrink-0"
                                    style={{
                                      color:
                                        c.metrics.roas >= hub.targetRoas
                                          ? "var(--b-success-ink)"
                                          : "var(--b-pitch-600)",
                                    }}
                                  >
                                    {c.metrics.roas.toFixed(1)}x
                                  </span>
                                ) : (
                                  <span
                                    className="text-[11px] tabular-nums shrink-0"
                                    style={{ color: "var(--b-pitch-500)" }}
                                  >
                                    {doneShots}/{c.shots.length}
                                  </span>
                                )}
                              </div>

                              <div
                                className="flex items-center justify-between gap-1.5 text-[11px] mt-0.5 tabular-nums"
                                style={{ color: "var(--b-pitch-500)" }}
                              >
                                <span className="truncate">
                                  {c.code} · {variants}{" "}
                                  {variants === 1 ? "ad" : "ads"}
                                </span>
                                {gem ? (
                                  <span
                                    className="font-medium shrink-0"
                                    style={{ color: "var(--b-blueprint-400)" }}
                                  >
                                    Swap hook
                                  </span>
                                ) : fatigued ? (
                                  <span
                                    className="font-medium shrink-0"
                                    style={{ color: "var(--b-orange-900)" }}
                                  >
                                    Fatigue
                                  </span>
                                ) : c.metrics.hookRate > 0 ? (
                                  <span className="shrink-0">
                                    {Math.round(c.metrics.hookRate)}% ·{" "}
                                    {Math.round(c.metrics.holdRate)}%
                                  </span>
                                ) : (
                                  <span className="truncate max-w-24">
                                    {c.creator}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Auto-Archived / Killed Drawer */}
              {killed.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowKilled((v) => !v)}
                    className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-medium"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <FaIcon
                        name="chevronRight"
                        className={cn(
                          "w-2.5 h-2.5 transition-transform duration-200 motion-reduce:transition-none",
                          showKilled && "rotate-90",
                        )}
                      />
                      Auto-killed ({killed.length})
                    </span>
                    <span className="tabular-nums">
                      $
                      {killed
                        .reduce((s, c) => s + c.metrics.spendUsd, 0)
                        .toLocaleString()}
                    </span>
                  </button>
                  {showKilled &&
                    killed.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectCreativeId(c.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded-(--b-radius) flex items-center justify-between text-xs transition"
                        style={{
                          background:
                            activeCreative?.id === c.id
                              ? "var(--b-white)"
                              : "transparent",
                          color: "var(--b-pitch-500)",
                        }}
                      >
                        <span className="truncate">
                          {c.code} · {c.title}
                        </span>
                        <Badge tone="danger">
                          {c.metrics.roas.toFixed(1)}x
                        </Badge>
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Subtle Keyboard Triage Footer */}
            <div
              className="hidden lg:flex items-center justify-between px-3 py-1.5 text-[11px] shrink-0"
              style={{
                color: "var(--b-pitch-500)",
                borderTop: "1px solid var(--b-line-card)",
                fontFamily: "var(--b-font-mono)",
              }}
            >
              <span>↑↓ step</span>
              <span>A approve</span>
              <span>X kill</span>
            </div>
          </aside>

          {/* RIGHT STAGE: Always-Live Inline Creative Studio */}
          {activeCreative ? (
            <InlineCreativeStudio hub={hub} creative={activeCreative} />
          ) : (
            <div
              className="flex-1 flex items-center justify-center p-8 text-xs"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Select an ad or click + New ad
            </div>
          )}
        </div>
      )}

      {/* Release 1010 Floating Bottom Bulk Action Capsule */}
      {selectedIds.length > 0 && queue !== "swipes" && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30">
          <div
            className="rounded-full px-3.5 py-2 flex items-center gap-2 text-xs shadow-lg"
            style={{
              background: "var(--b-fixed-black)",
              color: "#ffffff",
              border: "1px solid rgba(255,255,255,0.14)",
            }}
          >
            <span className="font-medium tabular-nums px-1">
              {selectedIds.length} selected
            </span>
            <Btn
              size="sm"
              severity="secondary"
              action={async () => {
                await marketingApi.bulkCreatives(
                  hub.id,
                  selectedIds,
                  "approve",
                );
                setSelectedIds([]);
              }}
            >
              Approve
            </Btn>
            <Btn
              size="sm"
              severity="bolster"
              action={async () => {
                await marketingApi.bulkCreatives(
                  hub.id,
                  selectedIds,
                  "bulk_launch",
                );
                setSelectedIds([]);
              }}
            >
              Bulk launch
            </Btn>
            <Btn
              size="sm"
              severity="secondary"
              action={async () => {
                await marketingApi.bulkCreatives(
                  hub.id,
                  selectedIds,
                  "clone_v2",
                );
                setSelectedIds([]);
              }}
            >
              Clone v2
            </Btn>
            <Btn
              size="sm"
              severity="secondary"
              action={async () => {
                await marketingApi.bulkCreatives(hub.id, selectedIds, "kill");
                setSelectedIds([]);
              }}
            >
              Kill
            </Btn>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2 py-1 opacity-75 hover:opacity-100"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {addingSwipe && (
        <AddSwipeDialog hub={hub} onClose={() => setAddingSwipe(false)} />
      )}
      {addingObjection && (
        <AddObjectionDialog
          hub={hub}
          onClose={() => setAddingObjection(false)}
        />
      )}
      {showExtension && (
        <ChromeExtensionDialog
          hub={hub}
          onClose={() => setShowExtension(false)}
        />
      )}
    </div>
  );
}

function AddSwipeDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [brand, setBrand] = useState("");
  const [platform, setPlatform] = useState<AdPlatformId>("meta");
  const [hookText, setHookText] = useState("");
  const [angle, setAngle] = useState("");
  const [notes, setNotes] = useState("");

  return (
    <HqDialog
      title="Save competitor ad"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!brand.trim() || !hookText.trim()}
            action={async () => {
              await marketingApi.addSwipe(hub.id, {
                brand: brand.trim(),
                platform,
                format: "Video",
                hookText: hookText.trim(),
                angle: angle.trim() || "Counter-angle",
                notes: notes.trim(),
              });
              toast.success("Saved to Swipe File");
              onClose();
            }}
          >
            Save
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <Input
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="Competitor brand"
          />
          <Choose
            value={platform}
            onChange={(v) => setPlatform(v as AdPlatformId)}
            options={AD_PLATFORMS.map((p) => ({
              value: p.id,
              label: p.label,
            }))}
          />
        </div>
        <Input
          value={hookText}
          onChange={(e) => setHookText(e.target.value)}
          placeholder="Opening 3s hook line"
        />
        <Input
          value={angle}
          onChange={(e) => setAngle(e.target.value)}
          placeholder="Angle"
        />
        <Textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes"
        />
      </div>
    </HqDialog>
  );
}

function AddObjectionDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [quote, setQuote] = useState("");
  const [bucket, setBucket] = useState("Switching cost");
  const [source, setSource] = useState("Sales calls");

  return (
    <HqDialog
      title="Log buyer objection"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            severity="bolster"
            disabled={!quote.trim()}
            action={async () => {
              await marketingApi.addObjection(hub.id, {
                quote: quote.trim(),
                bucket: bucket.trim() || "Objection",
                source: source.trim() || "Sales calls",
              });
              toast.success("Added objection");
              onClose();
            }}
          >
            Add
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <Textarea
          rows={2}
          value={quote}
          onChange={(e) => setQuote(e.target.value)}
          placeholder="Exact customer quote…"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <Input
            value={bucket}
            onChange={(e) => setBucket(e.target.value)}
            placeholder="Theme"
          />
          <Input
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Source"
          />
        </div>
      </div>
    </HqDialog>
  );
}

function ChromeExtensionDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const token = hub.commissionConfig.extensionToken || "bolster-ext-local";
  const endpointUrl = resolveMarketingPublicUrl(
    "/api/v1/marketing/extension/save",
  );
  const unpackedPath = "extensions/bolster-ad-saver";

  return (
    <HqDialog
      title="Chrome ad saver extension"
      onClose={onClose}
      footer={
        <>
          <Btn severity="tertiary-borderless" onClick={onClose}>
            Close
          </Btn>
          <Btn
            severity="info"
            action={async () => {
              const res = await fetch(endpointUrl, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-Bolster-Extension-Token": token,
                },
                body: JSON.stringify({
                  url: "https://www.facebook.com/ads/library/?id=998271625",
                  platform: "meta",
                  brand: "Buildertrend",
                  hookText:
                    "Stop chasing paper change orders on Friday afternoon",
                  angle: "Field change orders",
                  daysActive: 48,
                }),
              });
              if (!res.ok) {
                toast.error("Extension save failed");
                return;
              }
              await useMarketing.getState().loadHub(hub.id);
              toast.success("Saved live feed swipe via extension API");
              onClose();
            }}
          >
            Test extension save
          </Btn>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="space-y-1">
          <span style={{ color: "var(--b-pitch-500)" }}>
            1. Load unpacked in Chrome (chrome://extensions)
          </span>
          <div
            className="px-2.5 py-2 rounded-(--b-radius-control) flex items-center justify-between gap-2"
            style={{ background: "var(--b-cement-100)" }}
          >
            <code
              className="truncate"
              style={{
                color: "var(--b-pitch)",
                fontFamily: "var(--b-font-mono)",
              }}
            >
              {unpackedPath}
            </code>
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => {
                void copyToClipboard(unpackedPath);
                toast.success("Copied extension path");
              }}
            >
              Copy
            </Btn>
          </div>
        </div>

        <div className="space-y-1">
          <span style={{ color: "var(--b-pitch-500)" }}>
            2. Hub extension token
          </span>
          <div
            className="px-2.5 py-2 rounded-(--b-radius-control) flex items-center justify-between gap-2"
            style={{ background: "var(--b-cement-100)" }}
          >
            <code
              className="truncate"
              style={{
                color: "var(--b-pitch)",
                fontFamily: "var(--b-font-mono)",
              }}
            >
              {token}
            </code>
            <Btn
              size="sm"
              severity="secondary"
              onClick={() => {
                void copyToClipboard(token);
                toast.success("Copied extension token");
              }}
            >
              Copy
            </Btn>
          </div>
        </div>

        <div className="space-y-1">
          <span style={{ color: "var(--b-pitch-500)" }}>3. Endpoint</span>
          <code
            className="block px-2.5 py-2 rounded-(--b-radius-control) truncate"
            style={{
              background: "var(--b-cement-100)",
              color: "var(--b-pitch-600)",
              fontFamily: "var(--b-font-mono)",
            }}
          >
            {endpointUrl}
          </code>
        </div>
      </div>
    </HqDialog>
  );
}
