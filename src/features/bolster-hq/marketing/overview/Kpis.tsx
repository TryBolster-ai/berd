import type { ReactNode } from "react";
import { moneyIn, times } from "../format";
import { QUIET, STRONG } from "../parts";
import type { MarketingHub, MarketingNumbers } from "../types";
import type { Count } from "../useCounting";

/** The days as a line. Nothing with fewer than two of them: one is no line. */
function Sparkline({ points, color }: { points: number[]; color: string }) {
  if (points.length < 2) return null;
  const max = Math.max(...points, 0.01);
  const min = Math.min(...points, 0);
  const line = points
    .map((p, i) => {
      const x = 2 + (i / (points.length - 1)) * 68;
      const y = 22 - ((p - min) / (max - min)) * 18;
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
        points={line}
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** How much more or less than in the same number of days before. Nothing when there is
    nothing to compare with. What ads cost is not good or bad by itself, so it has no
    colour. */
function Change({
  now,
  before,
  plain = false,
}: {
  now: number | null;
  before: number | null | undefined;
  plain?: boolean;
}) {
  if (now == null || !before) return null;
  const part = Math.round((now / before - 1) * 100);
  return (
    <span
      className="tabular-nums font-medium"
      title="Compared with the same number of days before"
      style={{
        color: plain
          ? undefined
          : part < 0
            ? "var(--b-danger-ink)"
            : part > 0
              ? "var(--b-success-ink)"
              : undefined,
      }}
    >
      {part > 0 ? "+" : ""}
      {part}%
    </span>
  );
}

function Card({
  label,
  value,
  aside,
  line,
  foot,
}: {
  label: string;
  value: string;
  aside?: ReactNode;
  line?: ReactNode;
  foot: ReactNode;
}) {
  return (
    <div className="b-card p-3.5 space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span style={QUIET}>{label}</span>
        {aside}
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="text-2xl font-medium tabular-nums" style={STRONG}>
          {value}
        </div>
        {line}
      </div>
      <div
        className="text-[11px] tabular-nums flex items-center justify-between gap-2"
        style={QUIET}
      >
        {foot}
      </div>
    </div>
  );
}

export function Kpis({
  hub,
  numbers,
  count,
}: {
  hub: MarketingHub;
  numbers: MarketingNumbers | undefined;
  count: Count;
}) {
  const money = moneyIn(hub.currency);
  const total = numbers?.total;
  const before = numbers?.before;
  const days = numbers?.days ?? [];
  const daily = (of: (day: (typeof days)[number]) => number | null) =>
    days.map(of).filter((n): n is number => n !== null);

  const budget = (hub.monthlyBudgetUsd * days.length) / 30;
  const used = total && budget > 0 ? total.spend / budget : null;
  const filmed = hub.creatives.filter(
    (c) => ["live", "winner"].includes(c.stage) && c.metrics.hookRate > 0,
  );
  const average = (of: (c: (typeof filmed)[number]) => number) =>
    Math.round(filmed.reduce((sum, c) => sum + of(c), 0) / filmed.length);

  return (
    <div
      className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      aria-busy={!numbers || undefined}
    >
      <Card
        label="Return on ad spend"
        value={times(total && count.roas(total))}
        aside={
          total && (
            <Change
              now={count.roas(total)}
              before={before && count.roas(before)}
            />
          )
        }
        line={
          <Sparkline points={daily(count.roas)} color="var(--b-success-ink)" />
        }
        foot={
          <>
            <span>{count.label}</span>
            {hub.targetRoas > 0 && (
              <span>Target {times(hub.targetRoas, 1)}</span>
            )}
          </>
        }
      />
      <Card
        label="Spend"
        value={money(total?.spend)}
        aside={
          total && <Change now={total.spend} before={before?.spend} plain />
        }
        line={
          <Sparkline
            points={daily((d) => d.spend)}
            color="var(--b-blueprint-400)"
          />
        }
        foot={
          used === null ? (
            <span>No monthly budget set</span>
          ) : (
            <>
              <span
                className="flex-1 h-1 rounded-full overflow-hidden"
                style={{ background: "var(--b-cement-200)" }}
              >
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${Math.min(100, used * 100)}%`,
                    background:
                      used > 1
                        ? "var(--b-danger-ink)"
                        : "var(--b-blueprint-400)",
                  }}
                />
              </span>
              <span>{Math.round(used * 100)}% of budget</span>
            </>
          )
        }
      />
      <Card
        label="Sales from ads"
        value={money(total && count.revenue(total))}
        aside={
          total && (
            <Change
              now={count.revenue(total)}
              before={before && count.revenue(before)}
            />
          )
        }
        line={
          <Sparkline
            points={daily(count.revenue)}
            color="var(--b-success-ink)"
          />
        }
        foot={
          <>
            <span>
              {total ? Math.round(count.orders(total)).toLocaleString() : "–"}{" "}
              sales
            </span>
            <span>{money(total && count.cpa(total))} each</span>
          </>
        }
      />
      <Card
        label="Hook and hold"
        value={
          filmed.length
            ? `${average((c) => c.metrics.hookRate)}% / ${average((c) => c.metrics.holdRate)}%`
            : "–"
        }
        aside={<span style={QUIET}>{filmed.length} live</span>}
        foot={
          <>
            <span>Watch 3 seconds</span>
            <span>Of those, see half</span>
          </>
        }
      />
    </div>
  );
}
