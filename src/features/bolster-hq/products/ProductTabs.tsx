import type { ReactNode } from "react";
import { CountBadge } from "./parts";
import type { Product, ProductTab } from "./types";
import { openProduct, useProducts } from "./useProducts";

type TopSection = "overview" | "build" | "settings";

function activeSection(
  tab: ProductTab | null,
  settings: boolean,
): TopSection | null {
  if (settings) return "settings";
  if (tab === "setup" || tab === "health") return "overview";
  if (
    tab === "work" ||
    tab === "chat" ||
    tab === "code" ||
    tab === "spec" ||
    tab === "design"
  )
    return "build";
  return null;
}

/** Unified 3-tab underlined navigation bar for a product: Overview, Build, and Settings.
    Setup lives inline at the top of Overview whenever `product.stage !== "on"`. */
export function ProductTabs({
  product,
  tab,
  settings = false,
  action,
}: {
  product: Product;
  /** null while something else is open over them, such as settings. */
  tab: ProductTab | null;
  settings?: boolean;
  /** Optional single primary action aligned on the right on desktop. */
  action?: ReactNode;
}) {
  const active = activeSection(tab, settings);
  const openCodingId = useProducts((s) =>
    s.place.page === "product" && s.place.productId === product.id
      ? s.place.codingId
      : undefined,
  );
  const items: {
    id: TopSection;
    name: string;
    badge?: number;
    dot?: boolean;
    onOpen: () => void;
  }[] = [
    {
      id: "overview",
      name: "Overview",
      dot: product.stage !== "on",
      onOpen: () =>
        openProduct(product.id, {
          tab: "health",
          healthTab: "usage",
          changeId: undefined,
          settings: false,
        }),
    },
    {
      id: "build",
      name: "Build",
      badge: product.needsYou,
      onOpen: () => {
        if (openCodingId && tab !== "code") {
          openProduct(product.id, {
            tab: "code",
            changeId: undefined,
            settings: false,
          });
          return;
        }
        openProduct(product.id, {
          tab: "work",
          changeId: undefined,
          settings: false,
          ...(tab === "code" && { codingId: undefined }),
        });
      },
    },
    {
      id: "settings",
      name: "Settings",
      onOpen: () =>
        openProduct(product.id, {
          changeId: undefined,
          settings: true,
        }),
    },
  ];

  return (
    <div className="flex items-end justify-between gap-4 mt-3">
      <nav
        aria-label="Pages of this product"
        className="flex-1 sm:flex-initial grid sm:flex items-center sm:gap-1.5"
        style={{
          gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
        }}
      >
        {items.map((item) => {
          const isCurrent = item.id === active;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onOpen}
              aria-current={isCurrent ? "page" : undefined}
              className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 pt-2 pb-2.5 text-xs sm:text-sm whitespace-nowrap border-b-2 transition-colors"
              style={{
                borderBottomColor: isCurrent ? "var(--b-pitch)" : "transparent",
                color: isCurrent ? "var(--b-pitch)" : "var(--b-pitch-600)",
                fontWeight: isCurrent ? 500 : 400,
              }}
            >
              <span>{item.name}</span>
              {item.dot && (
                <span
                  role="img"
                  aria-label="Setup incomplete"
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ background: "var(--b-amber, #f59e0b)" }}
                />
              )}
              {item.badge ? (
                <CountBadge
                  count={item.badge}
                  tone="info"
                  label={`${item.badge} ${item.badge === 1 ? "thing needs" : "things need"} you`}
                />
              ) : null}
            </button>
          );
        })}
      </nav>
      {action && <div className="hidden sm:flex pb-2 shrink-0">{action}</div>}
    </div>
  );
}
