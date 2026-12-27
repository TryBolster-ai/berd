import { lazy, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { PageNeeds } from "../../apps/AppNeeds";
import { FaIcon } from "../../components/FaIcon";
import { OpensLater } from "../../components/OpensLater";
import { day, Muted, Pill, plural, Section } from "../parts";
import type { ProductDetail } from "../types";
import { openProduct, useProducts } from "../useProducts";
import { NorthStarCard } from "./NorthStarCard";
import { OpenBugsCard } from "./OpenBugsCard";
import { ReleaseList } from "./ReleaseList";
import { UsageChart } from "./UsageChart";
import { UsageTiles } from "./UsageTiles";
import { chartWeeks, splitReleases } from "./weeks";

const ReportBugDialog = lazy(() =>
  import("./ReportBugDialog").then((m) => ({
    default: m.ReportBugDialog,
  })),
);

export function UsagePage({
  detail,
  wide,
}: {
  detail: ProductDetail;
  wide: boolean;
}) {
  const { product } = detail;
  const usage = product.usage ?? [];
  const people = detail.people ?? [];
  const competitorsRows = detail.competitors?.rows ?? [];
  const routines = detail.routines ?? [];
  const bugs = detail.bugs ?? [];
  const now = new Date();
  const [reportingBug, setReportingBug] = useState(false);

  const hasSessions = people.length > 0;
  const hasCompetitors =
    competitorsRows.length > 0 ||
    routines.some((r) => r.kind === "competitors" && r.enabled);

  return (
    <>
      {usage.length > 0 ? (
        <>
          {/* Without it the graph stopped in some week, and nothing said why. */}
          <PageNeeds page="usage" />
          <div
            className={cn("grid gap-3", wide ? "grid-cols-4" : "grid-cols-2")}
          >
            <UsageTiles product={product} bugs={bugs} now={now} />
          </div>
          <UsageOverTime detail={detail} wide={wide} now={now} />
        </>
      ) : (
        <NotMeasuredYet product={product} />
      )}

      <MastersStrip detail={detail} />

      <div
        className={cn("grid gap-4", wide && usage.length > 0 && "grid-cols-2")}
      >
        {usage.length > 0 && <NorthStarCard product={product} now={now} />}
        <OpenBugsCard detail={detail} />
      </div>

      {(hasSessions || hasCompetitors) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {hasSessions && (
            <button
              type="button"
              onClick={() =>
                openProduct(product.id, {
                  tab: "health",
                  healthTab: "sessions",
                })
              }
              className="b-btn b-btn-ghost"
            >
              <FaIcon name="users" className="w-3 h-3" />
              Customer sessions ({people.length})
            </button>
          )}
          {hasCompetitors && (
            <button
              type="button"
              onClick={() =>
                openProduct(product.id, {
                  tab: "health",
                  healthTab: "competitors",
                })
              }
              className="b-btn b-btn-ghost"
            >
              <FaIcon name="table" className="w-3 h-3" />
              Competitors
            </button>
          )}
        </div>
      )}

      {/* Mobile primary action */}
      <div className="sm:hidden pt-1">
        <button
          type="button"
          onClick={() => setReportingBug(true)}
          className="b-btn b-btn-bolster w-full h-9"
        >
          Report a bug
        </button>
      </div>

      {reportingBug && (
        <OpensLater>
          <ReportBugDialog
            productId={product.id}
            onClose={() => setReportingBug(false)}
          />
        </OpensLater>
      )}
    </>
  );
}

/** Master spec and Master design entry points right on Overview. */
function MastersStrip({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const screens = detail.screens ?? [];
  const keeps = detail.keeps ?? [];
  const productKeeps = product.keeps ?? { confirmed: 0, unread: 0 };
  const systems = useProducts((s) => s.home?.systems) ?? [];
  const systemName =
    systems.find((s) => s.id === product.settings?.designSystemId)?.name ??
    "Default";
  const activeKeeps = keeps.filter((k) => !k.droppedAt);
  const unreadKeeps =
    activeKeeps.filter((k) => !k.confirmedAt).length || productKeeps.unread;
  const totalKeeps =
    activeKeeps.length || productKeeps.confirmed + productKeeps.unread;

  const specSummary = [
    totalKeeps > 0 ? plural(totalKeeps, "must-keep") : "No must-keeps yet",
    ...(unreadKeeps > 0 ? [`${unreadKeeps} to confirm`] : []),
    ...(product.spec?.updatedAt
      ? [`Updated ${day(product.spec.updatedAt)}`]
      : []),
  ].join(" · ");

  const designSummary = `${systemName} system · ${plural(screens.length, "screen")} on canvas`;

  return (
    <section
      aria-label="Master spec and master design"
      className="grid grid-cols-1 md:grid-cols-2 gap-3"
    >
      <div
        className="rounded-(--b-radius-card) px-4 py-3.5 flex items-center justify-between gap-3"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Master spec
            </span>
            {unreadKeeps > 0 && (
              <Pill tone="warn">{unreadKeeps} to confirm</Pill>
            )}
          </div>
          <Muted className="block mt-0.5 truncate">{specSummary}</Muted>
        </div>
        <button
          type="button"
          onClick={() => openProduct(product.id, { tab: "spec" })}
          className="b-btn b-btn-secondary shrink-0"
        >
          Open &amp; iterate
        </button>
      </div>

      <div
        className="rounded-(--b-radius-card) px-4 py-3.5 flex items-center justify-between gap-3"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Master design
            </span>
            {screens.length > 0 && (
              <Pill tone="info">{plural(screens.length, "screen")}</Pill>
            )}
          </div>
          <Muted className="block mt-0.5 truncate">{designSummary}</Muted>
        </div>
        <button
          type="button"
          onClick={() => openProduct(product.id, { tab: "design" })}
          className="b-btn b-btn-secondary shrink-0"
        >
          Open &amp; iterate
        </button>
      </div>
    </section>
  );
}

/** Compact, product-agnostic notice when usage telemetry has not arrived yet.
    Previously rendered a Bolster-specific "Connect Bolster" banner and a tall dashed box. */
function NotMeasuredYet({ product }: { product: ProductDetail["product"] }) {
  return (
    <div
      className="rounded-(--b-radius-card) px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div className="min-w-0">
        <span
          className="text-sm font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          Not measured
        </span>
        <Muted className="block mt-0.5">
          Usage metrics appear once analytics are connected or the counting
          change is live.
        </Muted>
      </div>
      {product.stage !== "on" && product.mayDecide && (
        <button
          type="button"
          onClick={() => openProduct(product.id, { tab: "setup" })}
          className="b-btn b-btn-secondary shrink-0"
        >
          Continue setup
        </button>
      )}
    </div>
  );
}

const LENGTHS = [8, 14, 26];

function UsageOverTime({
  detail: { product, bugs, releases },
  wide,
  now,
}: {
  detail: ProductDetail;
  wide: boolean;
  now: Date;
}) {
  const [length, setLength] = useState(14);
  const weeks = chartWeeks(product.usage, bugs, length, now);
  const { shown, older } = splitReleases(releases, weeks[0].week);
  return (
    <Section
      title="Usage and releases"
      help="Numbered pins mark changes reaching people; red dots mark open bugs reported that week."
      end={
        <fieldset
          className="inline-flex gap-0.5 p-0.5 rounded-(--b-radius) border-0 m-0"
          style={{ background: "var(--b-cement-200)" }}
        >
          <legend className="sr-only">How far back the graph goes</legend>
          {LENGTHS.map((n) => {
            const active = length === n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => setLength(n)}
                aria-pressed={active}
                className="px-2.5 py-1 rounded-(--b-radius-control) text-xs font-medium transition-colors"
                style={
                  active
                    ? {
                        background: "var(--b-white)",
                        color: "var(--b-pitch)",
                      }
                    : { color: "var(--b-pitch-600)" }
                }
              >
                {n}w
              </button>
            );
          })}
        </fieldset>
      }
    >
      <div
        className={cn(
          "grid gap-6",
          wide
            ? "grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]"
            : "grid-cols-[minmax(0,1fr)]",
        )}
      >
        <UsageChart key={length} weeks={weeks} releases={shown} />
        <ReleaseList shown={shown} older={older} />
      </div>
      <p
        className="flex items-start gap-2 pt-3"
        style={{
          borderTop: "1px solid var(--b-line-card)",
          color: "var(--b-pitch-600)",
        }}
      >
        <FaIcon name="clock" className="w-4 h-4 shrink-0" />
        <Muted>
          The answer comes 4 weeks after a change. When another change reached
          customers in the same weeks, nobody can tell which one did it.
        </Muted>
      </p>
    </Section>
  );
}
