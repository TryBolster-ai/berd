import { useEffect } from "react";
import { FaIcon } from "../components/FaIcon";
import { isTauriRuntime } from "../platform/bridge";
import { AllProducts } from "./AllProducts";
import { ChatTab } from "./chat/ChatTab";
import { CodeTab } from "./code/CodeTab";
import { DesignTab } from "./design/DesignTab";
import { SystemsPage } from "./design/SystemsPage";
import { HealthTab } from "./health/HealthTab";
import { moment, useAction, usePersonName } from "./parts";
import { ProductNeeds } from "./ProductNeeds";
import { ProductTabs } from "./ProductTabs";
import { SettingsPage } from "./setup/SettingsPage";
import { SetupPage } from "./setup/SetupPage";
import { SpecTab } from "./setup/SpecTab";
import type { ProductDetail, ProductTab } from "./types";
import {
  openAllProducts,
  openProduct,
  productApi,
  useAllPaused,
  useProducts,
} from "./useProducts";
import { ReviewPage } from "./work/ReviewPage";
import { WorkTab } from "./work/WorkTab";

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
  // The setup is gone from the moment the product is turned on. Its chat is there then.
  const tab =
    place.tab === "setup" && detail.product.stage === "on" ? "chat" : place.tab;
  if (tab === "setup" && !place.changeId && !place.settings)
    return <SetupPage detail={detail} />;

  const change = detail.changes.find((c) => c.id === place.changeId);
  const coding = tab === "code" && !change && !place.settings;
  const fullHeightCoding =
    coding && Boolean(place.codingId) && isTauriRuntime();
  return (
    <div className="h-full flex flex-col">
      {!fullHeightCoding && (
        <Header detail={detail} tab={tab} settings={Boolean(place.settings)} />
      )}
      {/* On every page of it, because without these none of them does its work. The setup
          has it too, below its own header. */}
      <div className="shrink-0 px-5 pt-4 empty:hidden">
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

function Header({
  detail,
  tab,
  settings,
}: {
  detail: ProductDetail;
  tab: ProductTab;
  settings: boolean;
}) {
  const { product } = detail;
  const nameOf = usePersonName();
  const { busy, error, run } = useAction();
  const allPaused = useAllPaused();
  const facts = [
    product.stage === "on"
      ? `Product manager: @${product.handle}`
      : "No product manager yet",
    `Responsible: ${product.responsibleId ? nameOf(product.responsibleId) : "any admin"}`,
    ...(product.paused || allPaused
      ? [allPaused ? "Everything is paused" : "Paused"]
      : product.nextCheckAt
        ? [`Next check ${moment(product.nextCheckAt)}`]
        : []),
  ];
  return (
    <header
      className="px-5 pt-3.5 pb-2.5 shrink-0"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={openAllProducts}
          aria-label="All products"
          className="b-icon-btn b-hover-btn lg:hidden -ml-1.5"
        >
          <FaIcon name="arrowLeft" className="w-4 h-4" />
        </button>
        <h1 className="b-h text-xl flex-1 flex items-center gap-2 min-w-0">
          <FaIcon
            name="box"
            className="w-4 h-4 shrink-0"
            style={{ color: "var(--b-pitch-600)" }}
          />
          <span className="truncate">{product.name}</span>
        </h1>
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
            className="b-btn b-btn-secondary"
          >
            <FaIcon
              name={product.paused ? "play" : "pause"}
              className="w-3 h-3"
            />
            {product.paused ? "Go on" : "Pause"}
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            openProduct(product.id, {
              changeId: undefined,
              settings: !settings,
            })
          }
          aria-label="Settings for this product"
          aria-pressed={settings}
          title="Settings for this product"
          className={`b-btn ${settings ? "b-btn-selected" : "b-btn-secondary"}`}
          style={{ width: 32, padding: 0 }}
        >
          <FaIcon name="settings" className="w-3.5 h-3.5" />
        </button>
      </div>
      <p className="text-xs mt-1" style={{ color: "var(--b-pitch-600)" }}>
        {facts.join(" · ")}
      </p>
      {error && (
        <p
          role="alert"
          className="text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {error}
        </p>
      )}
      <div className="mt-2.5">
        <ProductTabs product={product} tab={settings ? null : tab} />
      </div>
    </header>
  );
}
