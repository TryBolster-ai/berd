import { useMemo } from "react";
import { Badge, Btn } from "../ui";
import {
  type AdCreative,
  type AdPlatformId,
  type AttributionModelId,
  type MarketingHub,
  PLATFORM_BY_ID,
  type TimeframeId,
} from "./types";
import { marketingApi } from "./useMarketing";

const fmtUsd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

const TF_SCALE: Record<TimeframeId, number> = {
  "7d": 0.26,
  "14d": 0.49,
  "30d": 1,
  "90d": 2.74,
};

const MODEL_FACTOR: Record<AttributionModelId, number> = {
  first_party: 1,
  platform: 1.13,
  first_click: 0.94,
  linear: 1.03,
};

const MODEL_LABEL: Record<AttributionModelId, string> = {
  first_party: "First-party",
  platform: "Platform",
  first_click: "First-click",
  linear: "Linear",
};

function Sparkline({ points, color }: { points: number[]; color: string }) {
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(0.01, max - min);
  const coords = points
    .map((p, idx) => {
      const x = 2 + (idx / Math.max(1, points.length - 1)) * 68;
      const y = 22 - ((p - min) / span) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      width="72"
      height="24"
      viewBox="0 0 72 24"
      className="shrink-0"
      aria-hidden="true"
    >
      <polyline
        points={coords}
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface OverviewTabProps {
  hub: MarketingHub;
  timeframe: TimeframeId;
  attributionModel: AttributionModelId;
  onSelectCreative: (creative: AdCreative) => void;
  onSwitchTab: (tab: "factory" | "channels" | "partners" | "setup") => void;
}

/**
 * Silent-clarity Overview: 4 sparkline KPIs, Hook vs. Hold 4-quadrant matrix,
 * 1-line actionable plays, and attribution truth table. Zero filler prose.
 */
export function OverviewTab({
  hub,
  timeframe,
  attributionModel,
  onSelectCreative,
  onSwitchTab,
}: OverviewTabProps) {
  const scale = TF_SCALE[timeframe];
  const attrFactor = MODEL_FACTOR[attributionModel];

  const stats = useMemo(() => {
    const rawSpend = hub.campaigns.reduce((s, c) => s + (c.spendUsd || 0), 0);
    const rawPaidRev = hub.campaigns.reduce(
      (s, c) => s + (c.revenueUsd || 0),
      0,
    );
    const rawPaidConv = hub.campaigns.reduce(
      (s, c) => s + (c.conversions || 0),
      0,
    );
    const rawPartnerRev = hub.partners.reduce(
      (s, p) => s + (p.revenueUsd || 0),
      0,
    );
    const rawPartnerConv = hub.partners.reduce(
      (s, p) => s + (p.conversions || 0),
      0,
    );

    const paidSpend = Math.round(rawSpend * scale);
    const paidRev = Math.round(rawPaidRev * scale * attrFactor);
    const partnerRev = Math.round(rawPartnerRev * scale);
    const totalRev = paidRev + partnerRev;
    const totalConv = Math.max(
      1,
      Math.round((rawPaidConv + rawPartnerConv) * scale),
    );
    const blendedRoas = paidSpend > 0 ? totalRev / paidSpend : 0;
    const paidRoas = paidSpend > 0 ? paidRev / paidSpend : 0;
    const nCac = paidSpend / totalConv;

    const liveCreatives = hub.creatives.filter(
      (c) =>
        (c.stage === "live" || c.stage === "winner") && c.metrics.hookRate > 0,
    );
    const avgHook = liveCreatives.length
      ? liveCreatives.reduce((s, c) => s + c.metrics.hookRate, 0) /
        liveCreatives.length
      : 0;
    const avgHold = liveCreatives.length
      ? liveCreatives.reduce((s, c) => s + c.metrics.holdRate, 0) /
        liveCreatives.length
      : 0;

    const cap = Math.round(hub.monthlyBudgetUsd * scale);
    return {
      paidSpend,
      paidRev,
      partnerRev,
      totalRev,
      blendedRoas,
      paidRoas,
      nCac,
      avgHook,
      avgHold,
      liveCreatives,
      cap,
      budgetPct:
        cap > 0 ? Math.min(100, Math.round((paidSpend / cap) * 100)) : 0,
    };
  }, [hub, scale, attrFactor]);

  // Crisp 1-line next plays — zero paragraph explanations
  const plays = useMemo(() => {
    const list: Array<{
      id: string;
      tone: "info" | "danger" | "warn" | "brand";
      tag: string;
      title: string;
      stat: string;
      cta: string;
      run: () => unknown;
    }> = [];

    for (const c of hub.creatives) {
      if (
        c.stage === "live" &&
        c.metrics.hookRate > 0 &&
        c.metrics.hookRate < 25 &&
        c.metrics.holdRate >= 42
      ) {
        list.push({
          id: `gem-${c.id}`,
          tone: "info",
          tag: "Hidden gem",
          title: `${c.code} · ${c.title}`,
          stat: `${Math.round(c.metrics.hookRate)}% hook · ${Math.round(c.metrics.holdRate)}% hold`,
          cta: "Swap hook",
          run: () => marketingApi.iterateCreative(hub.id, c.id, "hook_swap"),
        });
      } else if (
        c.stage === "live" &&
        c.metrics.spendUsd >= 300 &&
        c.metrics.roas < 1.5
      ) {
        list.push({
          id: `bleed-${c.id}`,
          tone: "danger",
          tag: "Bleeder",
          title: `${c.code} · ${c.title}`,
          stat: `${fmtUsd(c.metrics.spendUsd)} · ${c.metrics.roas.toFixed(1)}x`,
          cta: "Kill",
          run: () =>
            marketingApi.updateCreative(hub.id, c.id, { stage: "killed" }),
        });
      } else if (c.stage === "live" && c.metrics.frequency >= 3.2) {
        list.push({
          id: `fatigue-${c.id}`,
          tone: "warn",
          tag: "Fatigue",
          title: `${c.code} · ${c.title}`,
          stat: `Freq ${c.metrics.frequency.toFixed(1)}`,
          cta: "Spawn v2",
          run: () => marketingApi.iterateCreative(hub.id, c.id, "hook_swap"),
        });
      }
    }

    const topPayout = hub.partners.find(
      (p) => p.unpaidCommissionUsd > 0 && p.status !== "payout_queued",
    );
    if (topPayout) {
      list.push({
        id: `pay-${topPayout.id}`,
        tone: "brand",
        tag: "Payout",
        title: topPayout.name,
        stat: `${fmtUsd(topPayout.unpaidCommissionUsd)} unpaid`,
        cta: "Queue",
        run: () => marketingApi.queuePartnerPayout(hub.id, topPayout.id),
      });
    }

    return list.slice(0, 5);
  }, [hub]);

  // Cross-channel rollup
  const channelRows = useMemo(() => {
    const byPlatform = new Map<
      AdPlatformId,
      {
        platform: AdPlatformId;
        spend: number;
        rev: number;
        conv: number;
        platformRev: number;
      }
    >();
    for (const c of hub.campaigns) {
      const cur = byPlatform.get(c.platform) ?? {
        platform: c.platform,
        spend: 0,
        rev: 0,
        conv: 0,
        platformRev: 0,
      };
      cur.spend += c.spendUsd * scale;
      cur.rev += c.revenueUsd * scale * attrFactor;
      cur.conv += Math.round(c.conversions * scale);
      cur.platformRev += c.spendUsd * scale * c.platformRoas;
      byPlatform.set(c.platform, cur);
    }
    return Array.from(byPlatform.values())
      .map((r) => ({
        ...r,
        platformRoas: r.spend > 0 ? r.platformRev / r.spend : 0,
        trueRoas: r.spend > 0 ? r.rev / r.spend : 0,
        cpa: r.conv > 0 ? r.spend / r.conv : 0,
      }))
      .sort((a, b) => b.spend - a.spend);
  }, [hub.campaigns, scale, attrFactor]);

  const partnerSummary = useMemo(() => {
    const conv = Math.round(
      hub.partners.reduce((s, p) => s + p.conversions, 0) * scale,
    );
    const rev = Math.round(
      hub.partners.reduce((s, p) => s + p.revenueUsd, 0) * scale,
    );
    const comm = Math.round(
      hub.partners.reduce(
        (s, p) => s + p.paidCommissionUsd + p.unpaidCommissionUsd,
        0,
      ) * scale,
    );
    return {
      conv,
      rev,
      comm,
      roas: comm > 0 ? rev / comm : 0,
      cpa: conv > 0 ? comm / conv : 0,
    };
  }, [hub.partners, scale]);

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-5">
      {/* 4 Sparkline KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="b-card p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: "var(--b-pitch-500)" }}>Blended ROAS</span>
            <span
              className="tabular-nums font-medium"
              style={{ color: "var(--b-success-ink)" }}
            >
              +14%
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div
              className="text-2xl font-medium tabular-nums"
              style={{ color: "var(--b-pitch)" }}
            >
              {stats.blendedRoas.toFixed(2)}x
            </div>
            <Sparkline
              points={[5.9, 6.1, 6.0, 6.6, 6.9, 7.1, stats.blendedRoas]}
              color="var(--b-success-ink)"
            />
          </div>
          <div
            className="text-[11px] tabular-nums flex items-center justify-between"
            style={{ color: "var(--b-pitch-500)" }}
          >
            <span>Paid {stats.paidRoas.toFixed(2)}x</span>
            <span>Target {hub.targetRoas.toFixed(1)}x</span>
          </div>
        </div>

        <div className="b-card p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: "var(--b-pitch-500)" }}>Spend</span>
            <span
              className="tabular-nums"
              style={{ color: "var(--b-pitch-500)" }}
            >
              nCAC {fmtUsd(stats.nCac)}
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div
              className="text-2xl font-medium tabular-nums"
              style={{ color: "var(--b-pitch)" }}
            >
              {fmtUsd(stats.paidSpend)}
            </div>
            <Sparkline
              points={[14, 17, 19, 20, 22, 24, 25]}
              color="var(--b-blueprint-400)"
            />
          </div>
          <div className="flex items-center gap-2">
            <div
              className="flex-1 h-1 rounded-full overflow-hidden"
              style={{ background: "var(--b-cement-200)" }}
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${stats.budgetPct}%`,
                  background: "var(--b-blueprint-400)",
                }}
              />
            </div>
            <span
              className="text-[11px] tabular-nums"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {stats.budgetPct}%
            </span>
          </div>
        </div>

        <div className="b-card p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: "var(--b-pitch-500)" }}>Revenue</span>
            <span
              className="tabular-nums font-medium"
              style={{ color: "var(--b-success-ink)" }}
            >
              +22%
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div
              className="text-2xl font-medium tabular-nums"
              style={{ color: "var(--b-pitch)" }}
            >
              {fmtUsd(stats.totalRev)}
            </div>
            <Sparkline
              points={[110, 124, 138, 146, 162, 171, 182]}
              color="var(--b-success-ink)"
            />
          </div>
          <div
            className="text-[11px] tabular-nums flex items-center justify-between"
            style={{ color: "var(--b-pitch-500)" }}
          >
            <span>Paid {fmtUsd(stats.paidRev)}</span>
            <span>Partners {fmtUsd(stats.partnerRev)}</span>
          </div>
        </div>

        <div className="b-card p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: "var(--b-pitch-500)" }}>Hook → Hold</span>
            <span
              className="tabular-nums"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {stats.liveCreatives.length} live
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div
              className="text-2xl font-medium tabular-nums"
              style={{ color: "var(--b-pitch)" }}
            >
              {Math.round(stats.avgHook)}% → {Math.round(stats.avgHold)}%
            </div>
            <Sparkline
              points={[25, 27, 29, 28, 30, 31, stats.avgHook || 31]}
              color="var(--b-orange-900)"
            />
          </div>
          <div
            className="text-[11px] tabular-nums flex items-center justify-between"
            style={{ color: "var(--b-pitch-500)" }}
          >
            <span>3s thumbstop</span>
            <span>15s thruplay</span>
          </div>
        </div>
      </div>

      {/* Hook vs. Hold Matrix + 1-Line Next Moves */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 b-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Hook vs. Hold
            </h2>
            <span
              className="text-[11px] tabular-nums"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Click any dot to open studio
            </span>
          </div>

          <div
            className="relative rounded-(--b-radius) p-2 overflow-hidden"
            style={{ background: "var(--b-cement-100)" }}
          >
            <svg
              viewBox="0 0 540 232"
              className="w-full h-56 select-none"
              role="img"
              aria-label="Hook rate versus hold rate diagnostic scatter chart"
            >
              {/* Subtle quadrant tints */}
              <rect
                x="245"
                y="12"
                width="280"
                height="94"
                rx="6"
                fill="#16a34a"
                fillOpacity="0.045"
              />
              <rect
                x="30"
                y="12"
                width="215"
                height="94"
                rx="6"
                fill="#2b6bff"
                fillOpacity="0.04"
              />
              <line
                x1="245"
                y1="12"
                x2="245"
                y2="204"
                stroke="var(--b-line-input)"
                strokeDasharray="4 4"
              />
              <line
                x1="30"
                y1="106"
                x2="525"
                y2="106"
                stroke="var(--b-line-input)"
                strokeDasharray="4 4"
              />

              {/* Concise 1-2 word quadrant labels */}
              <text x="40" y="28" fontSize="11" fill="var(--b-blueprint-400)">
                Hidden gems · Swap hook
              </text>
              <text x="258" y="28" fontSize="11" fill="var(--b-success-ink)">
                Winners · Scale
              </text>
              <text x="40" y="196" fontSize="11" fill="var(--b-danger-ink)">
                Bleeders · Kill
              </text>
              <text x="258" y="196" fontSize="11" fill="var(--b-orange-900)">
                Drop-off · Tighten body
              </text>

              <text x="220" y="222" fontSize="11" fill="var(--b-pitch-500)">
                Hook rate (25% →)
              </text>

              {(() => {
                const pts = stats.liveCreatives.map((c) => {
                  const cx = Math.max(
                    44,
                    Math.min(502, 44 + (c.metrics.hookRate / 55) * 460),
                  );
                  const cy = Math.max(
                    38,
                    Math.min(184, 196 - (c.metrics.holdRate / 65) * 166),
                  );
                  const r = Math.max(
                    7,
                    Math.min(13, 6 + Math.sqrt(c.metrics.spendUsd / 140)),
                  );
                  const fill =
                    c.metrics.hookRate >= 25 && c.metrics.holdRate >= 40
                      ? "#16a34a"
                      : c.metrics.hookRate < 25 && c.metrics.holdRate >= 40
                        ? "#2b6bff"
                        : c.metrics.hookRate >= 25 && c.metrics.holdRate < 40
                          ? "#d97706"
                          : "#dc2626";
                  const text = `${c.code} (${c.metrics.roas.toFixed(1)}x)`;
                  return { c, cx, cy, r, fill, text, w: text.length * 6.4 };
                });

                const placed: Array<{
                  x1: number;
                  y1: number;
                  x2: number;
                  y2: number;
                }> = [];

                const hitsAny = (
                  box: { x1: number; y1: number; x2: number; y2: number },
                  selfId: string,
                ) => {
                  if (
                    box.x1 < 34 ||
                    box.x2 > 532 ||
                    box.y1 < 32 ||
                    box.y2 > 186
                  ) {
                    return true;
                  }
                  for (const b of placed) {
                    if (
                      box.x1 < b.x2 + 4 &&
                      box.x2 + 4 > b.x1 &&
                      box.y1 < b.y2 + 3 &&
                      box.y2 + 3 > b.y1
                    ) {
                      return true;
                    }
                  }
                  for (const p of pts) {
                    if (p.c.id === selfId) continue;
                    if (
                      box.x1 < p.cx + p.r + 3 &&
                      box.x2 > p.cx - p.r - 3 &&
                      box.y1 < p.cy + p.r + 3 &&
                      box.y2 > p.cy - p.r - 3
                    ) {
                      return true;
                    }
                  }
                  return false;
                };

                return pts.map(({ c, cx, cy, r, fill, text, w }) => {
                  const candidates: Array<{
                    x: number;
                    y: number;
                    anchor: "start" | "middle" | "end";
                    box: { x1: number; y1: number; x2: number; y2: number };
                  }> = [
                    {
                      x: cx + r + 6,
                      y: cy + 4,
                      anchor: "start",
                      box: {
                        x1: cx + r + 6,
                        y1: cy - 8,
                        x2: cx + r + 6 + w,
                        y2: cy + 6,
                      },
                    },
                    {
                      x: cx,
                      y: cy - r - 6,
                      anchor: "middle",
                      box: {
                        x1: cx - w / 2,
                        y1: cy - r - 18,
                        x2: cx + w / 2,
                        y2: cy - r - 4,
                      },
                    },
                    {
                      x: cx,
                      y: cy + r + 14,
                      anchor: "middle",
                      box: {
                        x1: cx - w / 2,
                        y1: cy + r + 2,
                        x2: cx + w / 2,
                        y2: cy + r + 16,
                      },
                    },
                    {
                      x: cx - r - 6,
                      y: cy + 4,
                      anchor: "end",
                      box: {
                        x1: cx - r - 6 - w,
                        y1: cy - 8,
                        x2: cx - r - 6,
                        y2: cy + 6,
                      },
                    },
                  ];
                  const chosen =
                    candidates.find((cand) => !hitsAny(cand.box, c.id)) ??
                    candidates[1];
                  placed.push(chosen.box);
                  return (
                    // biome-ignore lint/a11y/useSemanticElements: interactive SVG scatter point
                    <g
                      key={c.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${c.code} ${c.title}`}
                      className="cursor-pointer outline-none"
                      onClick={() => onSelectCreative(c)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectCreative(c);
                        }
                      }}
                    >
                      <title>
                        {c.code} · {c.title} — {c.metrics.hookRate}% hook /{" "}
                        {c.metrics.holdRate}% hold / {c.metrics.roas}x
                      </title>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={fill}
                        fillOpacity={0.86}
                        stroke="var(--b-white)"
                        strokeWidth={1.5}
                      />
                      <text
                        x={chosen.x}
                        y={chosen.y}
                        textAnchor={chosen.anchor}
                        fontSize="11"
                        fontWeight="500"
                        fill="var(--b-pitch)"
                      >
                        {text}
                      </text>
                    </g>
                  );
                });
              })()}
            </svg>
          </div>
        </section>

        <section className="lg:col-span-5 b-card p-4 flex flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2
                className="text-sm font-medium"
                style={{ color: "var(--b-pitch)" }}
              >
                Next moves
              </h2>
              <Badge tone={plays.length > 0 ? "brand" : "success"}>
                {plays.length > 0 ? `${plays.length} ready` : "All clear"}
              </Badge>
            </div>

            {plays.length === 0 ? (
              <div
                className="rounded-(--b-radius) p-5 text-center text-xs"
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-pitch-500)",
                }}
              >
                All creatives and payouts within guardrails
              </div>
            ) : (
              <div className="space-y-1.5">
                {plays.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-(--b-radius) px-3 py-2 flex items-center justify-between gap-2"
                    style={{ background: "var(--b-cement-100)" }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Badge tone={p.tone}>{p.tag}</Badge>
                        <span
                          className="text-xs font-medium truncate"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {p.title}
                        </span>
                      </div>
                      <div
                        className="text-[11px] tabular-nums mt-0.5"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {p.stat}
                      </div>
                    </div>
                    <Btn
                      size="sm"
                      severity={p.tone === "info" ? "info" : "secondary"}
                      action={async () => {
                        await p.run();
                      }}
                    >
                      {p.cta}
                    </Btn>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div
            className="pt-2.5 flex items-center justify-between gap-2"
            style={{ borderTop: "1px solid var(--b-line-card)" }}
          >
            <button
              type="button"
              onClick={() => onSwitchTab("factory")}
              className="text-xs font-medium hover:underline"
              style={{ color: "var(--b-blueprint-400)" }}
            >
              Creative factory →
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab("channels")}
              className="text-xs font-medium hover:underline"
              style={{ color: "var(--b-pitch-600)" }}
            >
              All campaigns →
            </button>
          </div>
        </section>
      </div>

      {/* Attribution Truth Table */}
      <section className="b-card overflow-hidden">
        <div
          className="px-4 h-11 flex items-center justify-between gap-2"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <div className="flex items-center gap-2">
            <h2
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Attribution truth
            </h2>
            <Badge tone="plain">{MODEL_LABEL[attributionModel]}</Badge>
          </div>
          <button
            type="button"
            onClick={() => onSwitchTab("channels")}
            className="text-xs font-medium hover:underline"
            style={{ color: "var(--b-blueprint-400)" }}
          >
            Manage →
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-pitch-600)",
                  borderBottom: "1px solid var(--b-line-card)",
                }}
              >
                <th className="text-left font-medium px-4 py-2">Channel</th>
                <th className="text-right font-medium px-3 py-2">Spend</th>
                <th className="text-right font-medium px-3 py-2">Conv.</th>
                <th className="text-right font-medium px-3 py-2">Revenue</th>
                <th className="text-right font-medium px-3 py-2">Platform</th>
                <th className="text-right font-medium px-3 py-2">
                  {MODEL_LABEL[attributionModel]}
                </th>
                <th className="text-right font-medium px-4 py-2">CPA</th>
              </tr>
            </thead>
            <tbody>
              {channelRows.map((row) => {
                const meta = PLATFORM_BY_ID[row.platform];
                const belowTarget = row.trueRoas < hub.targetRoas;
                return (
                  <tr
                    key={row.platform}
                    style={{ borderBottom: "1px solid var(--b-line-card)" }}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: meta.accent }}
                        />
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {meta.label}
                        </span>
                      </div>
                    </td>
                    <td
                      className="px-3 py-2.5 text-right tabular-nums"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {fmtUsd(row.spend)}
                    </td>
                    <td
                      className="px-3 py-2.5 text-right tabular-nums"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {row.conv}
                    </td>
                    <td
                      className="px-3 py-2.5 text-right tabular-nums font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {fmtUsd(row.rev)}
                    </td>
                    <td
                      className="px-3 py-2.5 text-right tabular-nums"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {row.platformRoas.toFixed(2)}x
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {belowTarget ? (
                        <Badge tone="warn">{row.trueRoas.toFixed(2)}x</Badge>
                      ) : (
                        <span
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {row.trueRoas.toFixed(2)}x
                        </span>
                      )}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right tabular-nums"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {fmtUsd(row.cpa)}
                    </td>
                  </tr>
                );
              })}

              {hub.partners.length > 0 && (
                <tr>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ background: "#16a34a" }}
                      />
                      <span
                        className="font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        Referrals &amp; affiliates ({hub.partners.length})
                      </span>
                    </div>
                  </td>
                  <td
                    className="px-3 py-2.5 text-right tabular-nums"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    {fmtUsd(partnerSummary.comm)}
                  </td>
                  <td
                    className="px-3 py-2.5 text-right tabular-nums"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    {partnerSummary.conv}
                  </td>
                  <td
                    className="px-3 py-2.5 text-right tabular-nums font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {fmtUsd(partnerSummary.rev)}
                  </td>
                  <td
                    className="px-3 py-2.5 text-right tabular-nums"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    —
                  </td>
                  <td
                    className="px-3 py-2.5 text-right tabular-nums font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {partnerSummary.roas.toFixed(1)}x
                  </td>
                  <td
                    className="px-4 py-2.5 text-right tabular-nums"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    {fmtUsd(partnerSummary.cpa)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
