import { lazy, useState } from "react";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { OpensLater } from "../components/OpensLater";
import { useMay } from "../lib/permissions";
import { openExternalUrl } from "../platform/bridge";
import { ErrorText } from "../workflows/fields";
import { AddProductDialog } from "./AddProductDialog";
import {
  day,
  Empty,
  Muted,
  Pill,
  plural,
  Section,
  useAction,
  YouCount,
} from "./parts";
import type { Bug, NeedsYou, Product, ProductsHome, UsageWeek } from "./types";
import { lastFourWeeks, lastWeek } from "./health/weeks";
import { count, NOT_MEASURED } from "./health/words";
import { openProduct, productApi, useProducts } from "./useProducts";
import { Cell, ColumnNames } from "./work/ColumnList";
import { bugFacts } from "./work/changes";

// Loaded apart, so that this page never waits for a form most visits do not open.
const ReportBugDialog = lazy(() =>
  import("./health/ReportBugDialog").then((m) => ({
    default: m.ReportBugDialog,
  })),
);

/** Every product of the company: what waits for a person first, then how each one is
    doing, then the bugs that belong to none of them yet. */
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
    <div className="h-full overflow-y-auto b-scroll p-5 space-y-5">
      <Head home={home} />
      {home.products.length ? (
        <>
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
  const { products, allPaused, aiConnected } = home;
  const mayPause = useMay("admin");
  const { busy, error, run } = useAction();
  const [reporting, setReporting] = useState(false);
  return (
    <header className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="b-h text-xl">Products</h1>
          <Muted className="block mt-1">
            {[
              products.length > 0 && managersLine(products),
              allPaused && "Everything is paused.",
            ]
              .filter(Boolean)
              .join(" ")}
          </Muted>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="b-btn b-btn-secondary"
          >
            <FaIcon name="bug" className="w-3 h-3" />
            Report a bug
          </button>
          {mayPause && products.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => productApi.pauseAll(!allPaused))}
              className="b-btn b-btn-secondary"
            >
              <FaIcon name={allPaused ? "play" : "pause"} className="w-3 h-3" />
              {allPaused ? "Go on" : "Pause everything"}
            </button>
          )}
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {!aiConnected && (
        <Muted className="block">
          Product managers cannot think until an admin adds an AI key in
          Settings
        </Muted>
      )}
      {reporting && (
        <OpensLater>
          <ReportBugDialog
            productId={null}
            onClose={() => setReporting(false)}
          />
        </OpensLater>
      )}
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
  { icon: FaIconName; open: (item: NeedsYou) => void }
> = {
  Review: { icon: "pullRequest", open: openWork },
  Look: { icon: "sparkles", open: openWork },
  Confirm: {
    icon: "listBullet",
    open: ({ productId }) => openProduct(productId, { tab: "spec" }),
  },
  Continue: {
    icon: "box",
    open: ({ productId }) => openProduct(productId, { tab: "setup" }),
  },
};

function openWork({ productId, changeId }: NeedsYou) {
  openProduct(productId, { tab: "work", changeId: changeId ?? undefined });
}

/* On a phone each thing is a card of its own with a button as wide as the card, so that
   it can be pressed with a thumb. On a wider page they are lines of one card. */
const ONE_CARD =
  "sm:bg-(--b-white) sm:border sm:border-(--b-line-card) sm:rounded-(--b-radius-card) sm:[box-shadow:var(--b-shadow-sm)] sm:p-5";
const OWN_CARD =
  "max-sm:bg-(--b-white) max-sm:border max-sm:border-(--b-line-card) max-sm:rounded-(--b-radius-card) max-sm:[box-shadow:var(--b-shadow-sm)] max-sm:p-4";

function NeedsYouList({ home }: { home: ProductsHome }) {
  const { needsYou, products } = home;
  const nameOf = (id: string) => products.find((p) => p.id === id)?.name;
  return (
    <section className={`space-y-3 sm:space-y-1 ${ONE_CARD}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="b-h text-base flex items-center gap-2">
          Needs you <YouCount count={needsYou.length} />
        </h2>
        {needsYou.length > 0 && (
          <Muted>
            A product manager starts nothing by itself while 3 of its finished
            changes wait here
          </Muted>
        )}
      </div>
      {needsYou.length ? (
        <ul className="max-sm:space-y-3">
          {needsYou.map((item, i) => {
            const { icon, open } = ACTIONS[item.action];
            return (
              <li
                key={`${item.productId}:${item.changeId}:${item.action}`}
                className={`flex max-sm:flex-col sm:items-center gap-x-4 gap-y-3 sm:py-2.5 sm:border-t sm:first:border-t-0 sm:border-(--b-line-card) ${OWN_CARD}`}
              >
                <div className="flex-1 min-w-0 flex items-start gap-3">
                  <FaIcon
                    name={item.stuck ? "warning" : icon}
                    className="w-3.5 h-3.5 mt-1 shrink-0"
                    style={{ color: "var(--b-pitch-600)" }}
                  />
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
                  className={`b-btn max-sm:w-full max-sm:h-10 ${i === 0 ? "b-btn-bolster" : "b-btn-secondary"}`}
                >
                  {item.action}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Muted className="block">
          Nothing now. Finished changes and plans to decide on show here.
        </Muted>
      )}
    </section>
  );
}

const COLUMNS =
  "@4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_5rem_6rem_4.5rem]";

function ProductList({ home }: { home: ProductsHome }) {
  return (
    <section aria-label="Every product" className="@container">
      <div className="@4xl:bg-(--b-white) @4xl:border @4xl:border-(--b-line-card) @4xl:rounded-(--b-radius-card) @4xl:[box-shadow:var(--b-shadow-sm)]">
        <ColumnNames
          className={`px-5 ${COLUMNS}`}
          names={[
            "Product",
            "Must-keeps",
            "People using it",
            "North star, last 4 weeks",
            "Open bugs",
            "Manager",
            "Needs you",
          ]}
        />
        <ul className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] @4xl:block">
          {home.products.map((product) => (
            <ProductRow
              key={product.id}
              product={product}
              allPaused={home.allPaused}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

const measured = (value: number) => (
  <span className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
    {count(value)}
  </span>
);

/** One product. The whole row opens it, through the button that is its name: that
    button is stretched over the row, so there is one thing to reach with the keyboard. */
function ProductRow({
  product,
  allPaused,
}: {
  product: Product;
  allPaused: boolean;
}) {
  const { usage, keeps } = product;
  const { northStar } = product.spec;
  // The same weeks as under Health, so that the two pages never disagree.
  const now = new Date();
  const week = lastWeek(usage, now);
  const star = lastFourWeeks(usage, northStar?.name, now);
  return (
    <li
      className={`relative grid content-start items-center gap-x-4 gap-y-2 p-4 rounded-(--b-radius-card) bg-(--b-white) border border-(--b-line-card) @4xl:rounded-none @4xl:border-0 @4xl:border-t @4xl:px-5 @4xl:py-2 @4xl:min-h-12 @4xl:last:rounded-b-(--b-radius-card) hover:bg-(--b-cement-50) ${COLUMNS}`}
    >
      <button
        type="button"
        onClick={() => openProduct(product.id)}
        className="text-left text-sm font-medium min-w-0 break-words after:absolute after:inset-0"
        style={{ color: "var(--b-pitch)" }}
      >
        {product.name}
      </button>
      <Cell name="Must-keeps">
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
          <Muted>None yet</Muted>
        )}
      </Cell>
      <Cell name="People using it">
        {week ? (
          <span
            className="flex items-center gap-3"
            title={`People in the week of ${day(week.week)}`}
          >
            <PeopleLine weeks={usage.filter((u) => u.week <= week.week)} />
            {measured(week.people)}
          </span>
        ) : (
          <Muted>{NOT_MEASURED}</Muted>
        )}
      </Cell>
      <Cell name="North star, last 4 weeks">
        {northStar && star.finished !== null ? (
          <span>
            {measured(star.finished)}{" "}
            <Muted>
              {northStar.name}
              {/* Counting began, or the north star changed, less than 4 weeks ago. */}
              {star.weeks < 4 && ` in ${plural(star.weeks, "week")}`}
            </Muted>
          </span>
        ) : (
          <Muted>{NOT_MEASURED}</Muted>
        )}
      </Cell>
      <Cell name="Open bugs" className="text-sm @4xl:justify-end @4xl:max-w-15">
        {String(product.openBugs)}
      </Cell>
      <Cell name="Manager">
        <Manager product={product} allPaused={allPaused} />
      </Cell>
      <Cell name="Needs you">
        {product.needsYou > 0 && <YouCount count={product.needsYou} />}
      </Cell>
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
      // Above the button that covers the row.
      className="b-btn b-btn-secondary relative z-1"
    >
      Set up
    </button>
  );
}

const LINE = { width: 72, height: 20, edge: 3 };

/** How the number of people went over the last weeks. Only its shape, because the number
    that matters stands beside it, so it is left out for screen readers. One week alone
    has no shape, and nothing is drawn. */
function PeopleLine({ weeks }: { weeks: UsageWeek[] }) {
  if (weeks.length < 2) return null;
  const { width, height, edge } = LINE;
  // Placed by date, so that weeks nobody counted leave a longer stretch.
  const at = weeks.map((w) => Date.parse(w.week));
  const first = at[0];
  const span = at[at.length - 1] - first;
  const counts = weeks.map((w) => w.people);
  const low = Math.min(...counts);
  // The same number every week is a flat line, not a division by zero.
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
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={endX} cy={endY} r={2.5} fill="currentColor" />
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
    <Section
      title={
        <>
          Sort these bugs <YouCount count={unsorted.length} />
        </>
      }
      help="No product was a clear match. Say where each one belongs."
    >
      <ul>
        {shown.map((bug) => (
          <UnsortedBug key={bug.id} bug={bug} products={products} />
        ))}
      </ul>
      {unsorted.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="b-btn b-btn-ghost"
        >
          Show all {unsorted.length}
        </button>
      )}
    </Section>
  );
}

/** One bug that nobody could place. Yes agrees with the guess. Without a guess there is
    nothing to agree with, so it shows the list of products. The guess can change while
    this is open, so only what the person picked is remembered, and Yes always means the
    product that is named. */
function UnsortedBug({ bug, products }: { bug: Bug; products: Product[] }) {
  const guess = products.find((p) => p.id === bug.guessId);
  const [other, setOther] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const picking = other || picked !== null || !guess;
  const productId = picked ?? guess?.id ?? "";
  const { busy, error, run } = useAction();
  return (
    <li className="py-3 border-t first:border-t-0 border-(--b-line-card) space-y-2">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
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
