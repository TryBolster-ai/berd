import { lazy, useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { OpensLater } from "../components/OpensLater";
import { isTauriRuntime } from "../platform/bridge";
import { AllProducts } from "./AllProducts";
import { ChatTab } from "./chat/ChatTab";
import { CodeTab } from "./code/CodeTab";
import { DesignTab } from "./design/DesignTab";
import { SystemsPage } from "./design/SystemsPage";
import { HealthTab } from "./health/HealthTab";
import { moment, Pill, plural, useAction, usePersonName } from "./parts";
import { ProductNeeds } from "./ProductNeeds";
import { ProductTabs } from "./ProductTabs";
import { SettingsPage } from "./setup/SettingsPage";
import { SetupPage } from "./setup/SetupPage";
import { SpecTab } from "./setup/SpecTab";
import type {
  HealthTab as HealthTabId,
  ProductDetail,
  ProductTab,
} from "./types";
import {
  mayBeCoded,
  openAllProducts,
  openProduct,
  productApi,
  useAllPaused,
  useProducts,
} from "./useProducts";
import { AskForChangeDialog } from "./work/AskForChangeDialog";
import { ReviewPage } from "./work/ReviewPage";
import { WorkTab } from "./work/WorkTab";

const ReportBugDialog = lazy(() =>
  import("./health/ReportBugDialog").then((m) => ({
    default: m.ReportBugDialog,
  })),
);

/** Everything under Products in the sidebar. */
export function ProductsView() {
  const place = useProducts((s) => s.place);
  if (place.page === "all") return <AllProducts />;
  if (place.page === "systems")
    return <SystemsPage systemId={place.systemId} />;
  return <ProductPage key={place.productId} productId={place.productId} />;
}

function ProductPage({ productId }: { productId: string }) {
  const place = useProducts((s) => s.place);
  const detail = useProducts((s) => s.details[productId]);
  const refresh = useProducts((s) => s.refresh);
  const { error, run } = useAction();
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each product
  useEffect(() => {
    void run(() => refresh(productId));
  }, [productId]);

  if (place.page !== "product") return null;
  if (!detail)
    return (
      <div className="p-8 text-sm" style={{ color: "var(--b-pitch-600)" }}>
        {error || "Loading…"}
      </div>
    );
  // Once the product is turned on, Overview takes the place of setup.
  const tab: ProductTab =
    place.tab === "setup" && detail.product.stage === "on"
      ? "health"
      : place.tab;
  if (tab === "setup" && !place.changeId && !place.settings)
    return <SetupPage detail={detail} />;

  const change = detail.changes.find((c) => c.id === place.changeId);
  const coding = tab === "code" && !change && !place.settings;
  const fullHeightCoding =
    coding && Boolean(place.codingId) && isTauriRuntime();
  const hideHeader = fullHeightCoding || Boolean(change && !place.settings);

  return (
    <div
      className="h-full flex flex-col"
      style={{ background: "var(--b-page)" }}
    >
      {!hideHeader && (
        <Header
          detail={detail}
          tab={tab}
          healthTab={place.healthTab}
          settings={Boolean(place.settings)}
        />
      )}
      {/* On every page of it, because without these none of them does its work. The setup
          has it too, below its own header. */}
      <div className="shrink-0 px-4 sm:px-7 pt-4 empty:hidden">
        <ProductNeeds
          product={detail.product}
          page={coding ? "coding" : "product"}
        />
      </div>
      {place.settings ? (
        <SettingsPage detail={detail} />
      ) : change ? (
        <ReviewPage detail={detail} change={change} />
      ) : tab === "design" ? (
        <DesignTab detail={detail} seriesId={place.seriesId} />
      ) : tab === "spec" ? (
        <SpecTab detail={detail} />
      ) : tab === "work" ? (
        <WorkTab detail={detail} />
      ) : tab === "code" ? (
        <CodeTab detail={detail} codingId={place.codingId} />
      ) : tab === "health" ? (
        <HealthTab detail={detail} tab={place.healthTab} />
      ) : (
        <ChatTab detail={detail} />
      )}
    </div>
  );
}

function subViewLabel(
  tab: ProductTab,
  healthTab: HealthTabId,
  settings: boolean,
): {
  label: string;
  back: () => Partial<Parameters<typeof openProduct>[1]>;
} | null {
  if (settings) return null;
  if (tab === "spec")
    return {
      label: "Master spec",
      back: () => ({ tab: "health", healthTab: "usage", settings: false }),
    };
  if (tab === "design")
    return {
      label: "Master design",
      back: () => ({ tab: "health", healthTab: "usage", settings: false }),
    };
  if (tab === "health" && healthTab === "bugs")
    return {
      label: "Bugs",
      back: () => ({ tab: "health", healthTab: "usage", settings: false }),
    };
  if (tab === "health" && healthTab === "sessions")
    return {
      label: "Customer sessions",
      back: () => ({ tab: "health", healthTab: "usage", settings: false }),
    };
  if (tab === "health" && healthTab === "competitors")
    return {
      label: "Competitors",
      back: () => ({ tab: "health", healthTab: "usage", settings: false }),
    };
  if (tab === "chat")
    return {
      label: "Product chat",
      back: () => ({ tab: "work", settings: false }),
    };
  if (tab === "code")
    return {
      label: "Coding desk",
      back: () => ({ tab: "work", codingId: undefined, settings: false }),
    };
  return null;
}

function Header({
  detail,
  tab,
  healthTab,
  settings,
}: {
  detail: ProductDetail;
  tab: ProductTab;
  healthTab: HealthTabId;
  settings: boolean;
}) {
  const { product, changes } = detail;
  const nameOf = usePersonName();
  const { busy, error, run } = useAction();
  const allPaused = useAllPaused();
  const [reportingBug, setReportingBug] = useState(false);
  const [askingChange, setAskingChange] = useState(false);

  const subView = subViewLabel(tab, healthTab, settings);
  const activeCodingCount = changes.filter(
    (c) => c.status === "coding" || c.status === "building",
  ).length;
  const readyCount = changes.filter((c) => c.status === "ready").length;
  const primaryRepo =
    product.repos.find((r) => r.access === "change")?.repo ??
    product.repos[0]?.repo;

  const isBuildTab = !settings && (tab === "work" || tab === "code");
  const statusPill =
    product.stage === "on"
      ? product.paused || allPaused
        ? {
            label: allPaused ? "Everything paused" : "Paused",
            short: "Paused",
            tone: "plain" as const,
          }
        : { label: "Manager on", short: "On", tone: "info" as const }
      : product.stage === "setup"
        ? { label: "Setting up", short: "Setup", tone: "warn" as const }
        : { label: "No manager yet", short: "Off", tone: "plain" as const };

  const facts = isBuildTab
    ? [
        primaryRepo ?? `@${product.handle}`,
        ...(activeCodingCount > 0
          ? [`${plural(activeCodingCount, "active coding session")}`]
          : []),
        ...(readyCount > 0 ? [`${readyCount} ready to review`] : []),
        ...(product.paused || allPaused
          ? [allPaused ? "Everything is paused" : "Paused"]
          : []),
      ]
    : [
        product.stage === "on"
          ? `@${product.handle}`
          : "No product manager yet",
        `Responsible: ${product.responsibleId ? nameOf(product.responsibleId) : "any admin"}`,
        ...(product.paused || allPaused
          ? [allPaused ? "Everything is paused" : "Paused"]
          : product.nextCheckAt
            ? [`Next check ${moment(product.nextCheckAt)}`]
            : []),
      ];

  const isOverviewRoot = !settings && tab === "health" && healthTab === "usage";
  const isBuildRoot = !settings && tab === "work";
  const canStartCoding = mayBeCoded(product) && product.mayDecide;

  const primaryAction = isOverviewRoot ? (
    <button
      type="button"
      onClick={() => setReportingBug(true)}
      className="b-btn b-btn-bolster"
    >
      <FaIcon name="bug" className="w-3 h-3" />
      Report a bug
    </button>
  ) : isBuildRoot && canStartCoding ? (
    <button
      type="button"
      onClick={() =>
        openProduct(product.id, {
          tab: "code",
          codingId: undefined,
          changeId: undefined,
          settings: false,
        })
      }
      className="b-btn b-btn-bolster"
    >
      <FaIcon name="plus" className="w-3 h-3" />
      Start coding
    </button>
  ) : isBuildRoot && product.stage === "on" ? (
    <button
      type="button"
      onClick={() => setAskingChange(true)}
      className="b-btn b-btn-bolster"
    >
      <FaIcon name="plus" className="w-3 h-3" />
      Ask for a change
    </button>
  ) : null;

  const mobileSub = settings
    ? "Settings"
    : subView
      ? subView.label
      : tab === "work"
        ? (primaryRepo ?? "Build")
        : `@${product.handle} · Overview`;

  return (
    <header
      className="px-4 sm:px-7 pt-3 sm:pt-4 pb-0 shrink-0"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      {/* Desktop breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="hidden sm:flex items-center gap-1.5 text-xs mb-1.5"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <button
          type="button"
          onClick={openAllProducts}
          className="hover:underline"
        >
          Products
        </button>
        <span aria-hidden>/</span>
        {subView ? (
          <>
            <button
              type="button"
              onClick={() => openProduct(product.id, subView.back())}
              className="hover:underline"
            >
              {product.name}
            </button>
            <span aria-hidden>/</span>
            <span style={{ color: "var(--b-pitch)" }}>{subView.label}</span>
          </>
        ) : (
          <span style={{ color: "var(--b-pitch)" }}>{product.name}</span>
        )}
      </nav>

      {/* Title row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() =>
              subView
                ? openProduct(product.id, subView.back())
                : openAllProducts()
            }
            aria-label={subView ? `Back to ${product.name}` : "All products"}
            className="sm:hidden w-8 h-8 rounded-(--b-radius) grid place-items-center shrink-0 b-hover-btn"
            style={{
              border: "1px solid var(--b-line-card)",
              color: "var(--b-pitch)",
            }}
          >
            <FaIcon name="arrowLeft" className="w-3.5 h-3.5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="b-h text-lg sm:text-xl truncate">
                {product.name}
              </h1>
              <span className="hidden sm:inline-flex">
                <Pill tone={statusPill.tone}>{statusPill.label}</Pill>
              </span>
            </div>
            <p
              className="hidden sm:block text-xs mt-1 truncate"
              style={{ color: "var(--b-pitch-600)" }}
            >
              {facts.join(" · ")}
            </p>
            <p
              className="sm:hidden text-xs truncate"
              style={{ color: "var(--b-pitch-600)" }}
            >
              {mobileSub}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="sm:hidden">
            <Pill tone={statusPill.tone}>{statusPill.short}</Pill>
          </span>
          {/* While everything is paused, this would change nothing anybody can see. */}
          {product.stage === "on" && product.mayDecide && !allPaused && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() =>
                  productApi.update(product.id, { paused: !product.paused }),
                )
              }
              className="hidden sm:inline-flex b-btn b-btn-secondary"
            >
              <FaIcon
                name={product.paused ? "play" : "pause"}
                className="w-3 h-3"
              />
              {product.paused ? "Go on" : "Pause"}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="text-xs mt-1.5"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {error}
        </p>
      )}

      <ProductTabs
        product={product}
        tab={settings ? null : tab}
        settings={settings}
        action={primaryAction}
      />

      {reportingBug && (
        <OpensLater>
          <ReportBugDialog
            productId={product.id}
            onClose={() => setReportingBug(false)}
          />
        </OpensLater>
      )}
      {askingChange && (
        <AskForChangeDialog
          product={product}
          onClose={() => setAskingChange(false)}
        />
      )}
    </header>
  );
}
