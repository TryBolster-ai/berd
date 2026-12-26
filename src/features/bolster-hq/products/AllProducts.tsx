import { lazy, useState } from "react";
import { PageNeeds } from "../apps/AppNeeds";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { OpensLater } from "../components/OpensLater";
import { useMay } from "../lib/permissions";
import { openExternalUrl } from "../platform/bridge";
import { ErrorText } from "../workflows/fields";
import { AddProductDialog } from "./AddProductDialog";
import {
  CountBadge,
  day,
  Empty,
  Muted,
  Pill,
  plural,
  useAction,
  YouCount,
} from "./parts";
import type { Bug, NeedsYou, Product, ProductsHome, UsageWeek } from "./types";
import { addWeeks, lastFourWeeks, lastWeek, mondayOf } from "./health/weeks";
import { count, NOT_MEASURED } from "./health/words";
import {
  type DirectoryFilter,
  openProduct,
  productApi,
  useProducts,
} from "./useProducts";
import { bugFacts } from "./work/changes";

// Loaded apart, so that this page never waits for a form most visits do not open.
const ReportBugDialog = lazy(() =>
  import("./health/ReportBugDialog").then((m) => ({
    default: m.ReportBugDialog,
  })),
);

/** Every product of the company: portfolio pulse, what waits for a person first,
    filterable products directory, and unsorted bugs to triage. */
export function AllProducts() {
  const home = useProducts((s) => s.home);
  const error = useProducts((s) => s.error);
  if (!home)
    return (
      <div className="p-8 text-sm" style={{ color: "var(--b-pitch-600)" }}>
        {error || "Loading…"}
      </div>
    );
  return (
    <div
      className="h-full overflow-y-auto b-scroll p-4 sm:p-7 space-y-4"
      style={{ background: "var(--b-page)" }}
    >
      <Head home={home} />
      {home.products.length ? (
        <>
          <PortfolioPulse home={home} />
          <NeedsYouList home={home} />
          <ProductList home={home} />
        </>
      ) : (
        <NoProducts />
      )}
      {home.unsorted.length > 0 && <UnsortedBugs home={home} />}
    </div>
  );
}

function Head({ home }: { home: ProductsHome }) {
  const { products, allPaused, needsYou } = home;
  const mayAdmin = useMay("admin");
  const { busy, error, run } = useAction();
  const [reporting, setReporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const primaryAdd = mayAdmin && products.length > 0 && needsYou.length === 0;
  return (
    <header className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="b-h text-xl">Products</h1>
          <p className="text-sm mt-1" style={{ color: "var(--b-pitch-600)" }}>
            {[
              products.length > 0 && managersLine(products),
              allPaused && "Everything is paused.",
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="b-btn b-btn-secondary"
          >
            <FaIcon name="bug" className="w-3 h-3" />
            Report a bug
          </button>
          {mayAdmin && products.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => productApi.pauseAll(!allPaused))}
              className="hidden sm:inline-flex b-btn b-btn-secondary"
            >
              <FaIcon name={allPaused ? "play" : "pause"} className="w-3 h-3" />
              {allPaused ? "Go on" : "Pause everything"}
            </button>
          )}
          {mayAdmin && products.length > 0 && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={`hidden sm:inline-flex b-btn ${primaryAdd ? "b-btn-bolster" : "b-btn-secondary"}`}
            >
              <FaIcon name="plus" className="w-3 h-3" />
              Add a product
            </button>
          )}
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      <PageNeeds page="product" />
      {reporting && (
        <OpensLater>
          <ReportBugDialog
            productId={null}
            onClose={() => setReporting(false)}
          />
        </OpensLater>
      )}
      {adding && <AddProductDialog onClose={() => setAdding(false)} />}
    </header>
  );
}

function managersLine(products: Product[]) {
  const on = products.filter((p) => p.stage === "on").length;
  const setup = products.filter((p) => p.stage === "setup").length;
  const line = on
    ? `${on} of ${plural(products.length, "product")} ${on === 1 ? "has" : "have"} a product manager`
    : `None of ${plural(products.length, "product")} has a product manager yet`;
  return `${line}${setup ? `, and ${setup} ${setup === 1 ? "is" : "are"} being set up` : ""}.`;
}

function PortfolioPulse({ home }: { home: ProductsHome }) {
  const { products, needsYou, unsorted } = home;
  const now = new Date();
  const prevMonday = addWeeks(mondayOf(now), -2);

  const readyToMerge = needsYou.filter(
    (item) => item.action === "Review",
  ).length;
  const activeManagers = products.filter((p) => p.stage === "on").length;
  const settingUp = products.filter((p) => p.stage === "setup").length;

  let peopleNow = 0;
  let peoplePrev = 0;
  let measuredProducts = 0;
  for (const p of products) {
    const lw = lastWeek(p.usage, now);
    if (lw) {
      peopleNow += lw.people;
      measuredProducts += 1;
    }
    const prev = p.usage.find((u) => u.week === prevMonday);
    if (prev) peoplePrev += prev.people;
  }
  const peopleDelta =
    measuredProducts > 0 && peoplePrev > 0
      ? Math.round(((peopleNow - peoplePrev) / peoplePrev) * 100)
      : null;

  const openBugs = products.reduce((sum, p) => sum + p.openBugs, 0);

  return (
    <section
      aria-label="Portfolio summary"
      className="grid grid-cols-2 lg:grid-cols-4 gap-3"
    >
      <KpiCard
        label="Waiting for a decision"
        value={String(needsYou.length)}
        end={
          readyToMerge > 0 && (
            <Pill tone="info">{readyToMerge} ready to merge</Pill>
          )
        }
      />
      <KpiCard
        label="Active product managers"
        value={`${activeManagers} / ${products.length}`}
        end={settingUp > 0 && <Muted>{settingUp} setting up</Muted>}
      />
      <KpiCard
        label="People last week"
        value={measuredProducts > 0 ? count(peopleNow) : NOT_MEASURED}
        end={
          peopleDelta !== null && (
            <Pill tone={peopleDelta >= 0 ? "info" : "warn"}>
              {peopleDelta >= 0 ? `+${peopleDelta}%` : `${peopleDelta}%`}
            </Pill>
          )
        }
      />
      <KpiCard
        label="Open bugs"
        value={String(openBugs)}
        end={
          unsorted.length > 0 && (
            <Pill tone="warn">{unsorted.length} to sort</Pill>
          )
        }
      />
    </section>
  );
}

function KpiCard({
  label,
  value,
  end,
}: {
  label: string;
  value: string;
  end?: React.ReactNode;
}) {
  return (
    <div
      className="rounded-(--b-radius-card) px-4 py-3.5 flex flex-col gap-1 min-w-0"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <Muted className="truncate">{label}</Muted>
      <div className="flex items-baseline justify-between gap-2 min-w-0">
        <span className="b-h text-[22px] leading-tight tabular-nums truncate">
          {value}
        </span>
        {end && <span className="hidden sm:inline-flex shrink-0">{end}</span>}
      </div>
    </div>
  );
}

function NoProducts() {
  const mayAdd = useMay("admin");
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Empty
        action={
          mayAdd && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="b-btn b-btn-bolster"
            >
              <FaIcon name="plus" className="w-3 h-3" />
              Add a product
            </button>
          )
        }
      >
        {mayAdd
          ? "No products yet. Add one here, or with the plus beside Products in the sidebar."
          : "No products yet. An admin can add one with the plus beside Products in the sidebar."}
      </Empty>
      {adding && <AddProductDialog onClose={() => setAdding(false)} />}
    </>
  );
}

const ACTIONS: Record<
  NeedsYou["action"],
  {
    icon: FaIconName;
    tint: "info" | "warn" | "plain";
    open: (item: NeedsYou) => void;
  }
> = {
  Review: { icon: "pullRequest", tint: "info", open: openWork },
  Look: { icon: "sparkles", tint: "plain", open: openWork },
  Confirm: {
    icon: "listBullet",
    tint: "warn",
    open: ({ productId }) => openProduct(productId, { tab: "spec" }),
  },
  Continue: {
    icon: "box",
    tint: "warn",
    open: ({ productId }) => openProduct(productId, { tab: "setup" }),
  },
};

function openWork({ productId, changeId }: NeedsYou) {
  openProduct(productId, { tab: "work", changeId: changeId ?? undefined });
}

const KIND_TINT = {
  info: {
    background: "var(--b-blueprint-50)",
    color: "var(--b-blueprint-600)",
  },
  warn: {
    background: "var(--b-orange-100)",
    color: "var(--b-orange-900)",
  },
  plain: {
    background: "var(--b-cement-200)",
    color: "var(--b-pitch)",
  },
} as const;

function NeedsYouList({ home }: { home: ProductsHome }) {
  const { needsYou, products } = home;
  const nameOf = (id: string) => products.find((p) => p.id === id)?.name;
  return (
    <section className="sm:rounded-(--b-radius-card) sm:overflow-hidden sm:bg-(--b-white) sm:border sm:border-(--b-line-card)">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-2.5 sm:mb-0 sm:px-5 sm:py-3.5 sm:border-b sm:border-(--b-line-card)">
        <h2 className="b-h text-base flex items-center gap-2">
          Needs you <CountBadge count={needsYou.length} tone="info" />
        </h2>
        {needsYou.length > 0 && (
          <Muted>
            A product manager starts nothing by itself while 3 of its finished
            changes wait here
          </Muted>
        )}
      </div>
      {needsYou.length ? (
        <ul className="space-y-2.5 sm:space-y-0 sm:divide-y sm:divide-(--b-line-card)">
          {needsYou.map((item, i) => {
            const { icon, tint, open } = ACTIONS[item.action];
            const iconStyle = KIND_TINT[item.stuck ? "warn" : tint];
            return (
              <li
                key={`${item.productId}:${item.changeId}:${item.action}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:px-5 sm:py-3.5 rounded-(--b-radius-card) sm:rounded-none bg-(--b-white) border border-(--b-line-card) sm:border-0"
              >
                <div className="flex-1 min-w-0 flex items-start gap-3">
                  <span
                    className="w-7 h-7 rounded-(--b-radius) grid place-items-center shrink-0 mt-0.5"
                    style={iconStyle}
                  >
                    <FaIcon
                      name={item.stuck ? "warning" : icon}
                      className="w-3.5 h-3.5"
                    />
                  </span>
                  <div className="min-w-0 break-words">
                    <div
                      className="text-sm font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {item.title}
                    </div>
                    <Muted className="block mt-0.5">
                      {[nameOf(item.productId), item.detail]
                        .filter(Boolean)
                        .join(" · ")}
                    </Muted>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => open(item)}
                  aria-label={`${item.action}: ${item.title}`}
                  className={`b-btn max-sm:w-full max-sm:h-9 shrink-0 ${i === 0 ? "b-btn-bolster" : "b-btn-secondary"}`}
                >
                  {item.action}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="px-0 sm:px-5 py-3">
          <Muted className="block">
            Nothing now. Finished changes and plans to decide on show here.
          </Muted>
        </div>
      )}
    </section>
  );
}

const COLUMNS =
  "@4xl:grid-cols-[minmax(170px,1.45fr)_136px_136px_minmax(145px,1.2fr)_74px_96px_76px]";

function ProductList({ home }: { home: ProductsHome }) {
  const filter = useProducts((s) => s.directoryFilter);
  const search = useProducts((s) => s.directorySearch);
  const setFilter = useProducts((s) => s.setDirectoryFilter);
  const setSearch = useProducts((s) => s.setDirectorySearch);

  const counts = {
    all: home.products.length,
    needs_you: home.products.filter((p) => p.needsYou > 0).length,
    active: home.products.filter((p) => p.stage === "on").length,
    setup: home.products.filter((p) => p.stage === "setup").length,
  };

  const query = search.trim().toLowerCase();
  const visible = home.products.filter((p) => {
    if (filter === "needs_you" && p.needsYou === 0) return false;
    if (filter === "active" && p.stage !== "on") return false;
    if (filter === "setup" && p.stage !== "setup") return false;
    if (query) {
      const hay = `${p.name} ${p.handle} ${p.covers}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const filters: { id: DirectoryFilter; label: string }[] = [
    { id: "all", label: `All (${counts.all})` },
    { id: "needs_you", label: `Needs you (${counts.needs_you})` },
    { id: "active", label: `Active (${counts.active})` },
    { id: "setup", label: `Setting up (${counts.setup})` },
  ];

  return (
    <section
      aria-label="Every product"
      className="@container space-y-2.5 @4xl:space-y-0"
    >
      <div className="@4xl:bg-(--b-white) @4xl:border @4xl:border-(--b-line-card) @4xl:rounded-(--b-radius-card) @4xl:overflow-hidden">
        {/* Filter & search toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 @4xl:px-5 @4xl:py-3 @4xl:border-b @4xl:border-(--b-line-card)">
          <fieldset
            className="inline-flex gap-0.5 p-0.5 rounded-(--b-radius) overflow-x-auto b-no-scrollbar max-w-full border-0 m-0"
            style={{ background: "var(--b-cement-200)" }}
          >
            <legend className="sr-only">Filter products by state</legend>
            {filters.map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  aria-pressed={active}
                  className="px-2.5 py-1 rounded-(--b-radius-control) text-xs font-medium whitespace-nowrap transition-colors"
                  style={
                    active
                      ? {
                          background: "var(--b-white)",
                          color: "var(--b-pitch)",
                        }
                      : { color: "var(--b-pitch-600)" }
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </fieldset>
          <label className="relative flex items-center w-full sm:w-60">
            <FaIcon
              name="search"
              className="w-3.5 h-3.5 absolute left-2.5 pointer-events-none"
              style={{ color: "var(--b-pitch-500)" }}
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter products"
              aria-label="Filter products"
              className="b-input w-full h-8 pl-8 pr-2.5 text-xs"
            />
          </label>
        </div>

        {/* Desktop table header */}
        <div
          aria-hidden="true"
          className={`hidden @4xl:grid items-center gap-3 px-5 h-9 text-xs font-medium border-b border-(--b-line-card) ${COLUMNS}`}
          style={{
            background: "var(--b-page)",
            color: "var(--b-pitch-600)",
          }}
        >
          <span>Product</span>
          <span>Must-keeps</span>
          <span>People last week</span>
          <span>North star (4w)</span>
          <span>Bugs</span>
          <span>Manager</span>
          <span>Needs you</span>
        </div>

        {visible.length > 0 ? (
          <ul className="grid gap-2.5 @4xl:gap-0 grid-cols-1 @4xl:block @4xl:divide-y @4xl:divide-(--b-line-card)">
            {visible.map((product) => (
              <ProductRow
                key={product.id}
                product={product}
                allPaused={home.allPaused}
              />
            ))}
          </ul>
        ) : (
          <div className="p-6 text-center">
            <Muted>No products match this filter.</Muted>
          </div>
        )}
      </div>
    </section>
  );
}

const measured = (value: number) => (
  <span
    className="text-sm font-medium tabular-nums"
    style={{ color: "var(--b-pitch)" }}
  >
    {count(value)}
  </span>
);

/** One product. The whole row opens it through the stretched button on its name,
    so keyboard navigation has a single stop per row. Each metric is rendered once and
    laid out as a compact card on narrow screens or a 7-column row on desktop. */
function ProductRow({
  product,
  allPaused,
}: {
  product: Product;
  allPaused: boolean;
}) {
  const { usage, keeps } = product;
  const { northStar } = product.spec;
  const now = new Date();
  const week = lastWeek(usage, now);
  const star = lastFourWeeks(usage, northStar?.name, now);

  return (
    <li
      className={`relative grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-(--b-radius-card) bg-(--b-white) border border-(--b-line-card) p-4 @4xl:p-0 @4xl:rounded-none @4xl:border-0 @4xl:px-5 @4xl:py-2.5 @4xl:min-h-[54px] @4xl:items-center @4xl:gap-3 hover:bg-(--b-cement-50) ${COLUMNS}`}
    >
      {/* Product name & handle */}
      <div className="col-span-2 @4xl:col-span-1 min-w-0">
        <button
          type="button"
          onClick={() => openProduct(product.id)}
          className="text-left text-sm font-medium min-w-0 break-words after:absolute after:inset-0"
          style={{ color: "var(--b-pitch)" }}
        >
          {product.name}
        </button>
        <Muted className="block truncate">
          {product.stage === "setup" ? "Setting up" : `@${product.handle}`}
        </Muted>
      </div>

      {/* Must-keeps */}
      <div className="col-span-3 @4xl:col-span-1 min-w-0 order-5 @4xl:order-none">
        {keeps.confirmed || keeps.unread ? (
          <span className="flex flex-wrap gap-1">
            {keeps.confirmed > 0 && (
              <Pill icon="check">{keeps.confirmed} confirmed</Pill>
            )}
            {keeps.unread > 0 && (
              <Pill tone="warn">{keeps.unread} to read</Pill>
            )}
          </span>
        ) : (
          <Muted className="hidden @4xl:inline">None yet</Muted>
        )}
      </div>

      {/* People last week */}
      <div className="min-w-0 order-2 @4xl:order-none pt-2.5 @4xl:pt-0 border-t border-(--b-line-card) @4xl:border-t-0">
        <Muted className="block @4xl:hidden">People</Muted>
        {week ? (
          <span
            className="inline-flex items-center gap-2.5"
            title={`People in the week of ${day(week.week)}`}
          >
            <span className="hidden @4xl:inline-flex">
              <PeopleLine weeks={usage.filter((u) => u.week <= week.week)} />
            </span>
            {measured(week.people)}
          </span>
        ) : (
          <Muted>{NOT_MEASURED}</Muted>
        )}
      </div>

      {/* North star (4w) */}
      <div className="min-w-0 order-3 @4xl:order-none pt-2.5 @4xl:pt-0 border-t border-(--b-line-card) @4xl:border-t-0 truncate">
        <Muted className="block @4xl:hidden">North star</Muted>
        {northStar && star.finished !== null ? (
          <span>
            {measured(star.finished)}{" "}
            <Muted className="hidden @4xl:inline">
              {northStar.name}
              {star.weeks < 4 && ` in ${plural(star.weeks, "week")}`}
            </Muted>
          </span>
        ) : (
          <Muted>{NOT_MEASURED}</Muted>
        )}
      </div>

      {/* Open bugs */}
      <div className="min-w-0 order-4 @4xl:order-none pt-2.5 @4xl:pt-0 border-t border-(--b-line-card) @4xl:border-t-0">
        <Muted className="block @4xl:hidden">Open bugs</Muted>
        {product.openBugs >= 5 ? (
          <Pill tone="bad">{product.openBugs}</Pill>
        ) : (
          <span
            className="text-sm font-medium tabular-nums"
            style={{ color: "var(--b-pitch)" }}
          >
            {product.openBugs}
          </span>
        )}
      </div>

      {/* Manager */}
      <div className="min-w-0 order-1 @4xl:order-none justify-self-end @4xl:justify-self-start">
        <Manager product={product} allPaused={allPaused} />
      </div>

      {/* Needs you */}
      <div className="hidden @4xl:block min-w-0">
        {product.needsYou > 0 ? (
          <YouCount count={product.needsYou} />
        ) : (
          <Muted>—</Muted>
        )}
      </div>
    </li>
  );
}

function Manager({
  product,
  allPaused,
}: {
  product: Product;
  allPaused: boolean;
}) {
  if (product.stage === "setup") return <Pill tone="warn">Setting up</Pill>;
  if (product.stage === "on")
    return product.paused || allPaused ? (
      <Pill>Paused</Pill>
    ) : (
      <Pill tone="info">On</Pill>
    );
  if (!product.mayDecide) return <Muted>None yet</Muted>;
  return (
    <button
      type="button"
      onClick={() => openProduct(product.id, { tab: "setup" })}
      aria-label={`Set up ${product.name}`}
      className="b-btn b-btn-secondary relative z-1"
    >
      Set up
    </button>
  );
}

const LINE = { width: 56, height: 18, edge: 2.5 };

/** Sparkline of people using the product over recent weeks. */
function PeopleLine({ weeks }: { weeks: UsageWeek[] }) {
  if (weeks.length < 2) return null;
  const { width, height, edge } = LINE;
  const at = weeks.map((w) => Date.parse(w.week));
  const first = at[0];
  const span = at[at.length - 1] - first || 1;
  const counts = weeks.map((w) => w.people);
  const low = Math.min(...counts);
  const range = Math.max(...counts) - low || 1;
  const points = counts.map((n, i) => [
    edge + ((at[i] - first) / span) * (width - 2 * edge),
    height - edge - ((n - low) / range) * (height - 2 * edge),
  ]);
  const [endX, endY] = points[points.length - 1];
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      className="shrink-0"
      style={{ color: "var(--b-blueprint)" }}
    >
      <polyline
        points={points.map((p) => p.join(",")).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={endX} cy={endY} r={2.2} fill="currentColor" />
    </svg>
  );
}

/** How many unsorted bugs show at first. */
const FIRST_BUGS = 10;

function UnsortedBugs({ home }: { home: ProductsHome }) {
  const [all, setAll] = useState(false);
  const { unsorted, products } = home;
  const shown = all ? unsorted : unsorted.slice(0, FIRST_BUGS);
  return (
    <section
      className="rounded-(--b-radius-card) overflow-hidden"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div
        className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2"
        style={{ borderBottom: "1px solid var(--b-line-card)" }}
      >
        <h2 className="b-h text-base flex items-center gap-2">
          Sort incoming bugs <CountBadge count={unsorted.length} tone="warn" />
        </h2>
        <Muted>No product was a clear match. Say where each one belongs.</Muted>
      </div>
      <ul className="divide-y divide-(--b-line-card)">
        {shown.map((bug) => (
          <UnsortedBug key={bug.id} bug={bug} products={products} />
        ))}
      </ul>
      {unsorted.length > shown.length && (
        <div
          className="px-4 sm:px-5 py-2.5"
          style={{ borderTop: "1px solid var(--b-line-card)" }}
        >
          <button
            type="button"
            onClick={() => setAll(true)}
            className="b-btn b-btn-ghost"
          >
            Show all {unsorted.length}
          </button>
        </div>
      )}
    </section>
  );
}

function UnsortedBug({ bug, products }: { bug: Bug; products: Product[] }) {
  const guess = products.find((p) => p.id === bug.guessId);
  const [other, setOther] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const picking = other || picked !== null || !guess;
  const productId = picked ?? guess?.id ?? "";
  const { busy, error, run } = useAction();
  return (
    <li className="px-4 sm:px-5 py-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
        <div className="flex-1 basis-64 min-w-0 flex items-start gap-3">
          <FaIcon
            name="bug"
            className="w-3.5 h-3.5 mt-1 shrink-0"
            style={{ color: "var(--b-danger-ink)" }}
          />
          <div className="min-w-0 break-words">
            <div
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              {bug.title}
            </div>
            <Muted className="block mt-0.5">
              {[bug.page, ...bugFacts(bug)].filter(Boolean).join(" · ")}
              {bug.url && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(bug.url)}
                    className="font-medium hover:underline"
                    style={{ color: "var(--b-blueprint)" }}
                  >
                    {bug.source === "github"
                      ? "Open in GitHub"
                      : "Open the report"}
                  </button>
                </>
              )}
            </Muted>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
          {picking ? (
            <select
              value={productId}
              onChange={(e) => setPicked(e.target.value)}
              aria-label={`The product “${bug.title}” belongs to`}
              className="b-input px-2.5 py-1.5 text-sm max-w-full"
            >
              <option value="">Pick a product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-sm">
              <Muted>Looks like</Muted>{" "}
              <span className="font-medium">{guess?.name}</span>
            </span>
          )}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={busy || !productId}
              onClick={() =>
                run(() => productApi.updateBug(bug, { productId }))
              }
              className="b-btn b-btn-secondary"
            >
              {picking ? "Put it there" : "Yes"}
            </button>
            {!picking && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setOther(true)}
                className="b-btn b-btn-ghost"
              >
                Pick another
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() => productApi.updateBug(bug, { status: "not_a_bug" }))
              }
              className="b-btn b-btn-ghost"
            >
              Not a bug
            </button>
          </div>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
