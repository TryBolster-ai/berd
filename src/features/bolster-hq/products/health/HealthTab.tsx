import { useRef } from "react";
import { useMay } from "../../lib/permissions";
import { Muted } from "../parts";
import type { HealthTab as HealthTabId, ProductDetail } from "../types";
import { openProduct } from "../useProducts";
import { BugsPage } from "./BugsPage";
import { CompetitorsPage } from "./CompetitorsPage";
import { ReportBugButton } from "./ReportBugDialog";
import { SendNumbersButton } from "./SendNumbersDialog";
import { SessionsPage } from "./SessionsPage";
import { UsagePage } from "./UsagePage";
import { useWidth } from "./useWidth";

const PAGES: { id: HealthTabId; name: string }[] = [
  { id: "usage", name: "Usage" },
  { id: "bugs", name: "Bugs" },
  { id: "sessions", name: "Sessions" },
  { id: "competitors", name: "Competitors" },
];

/** The least room for two columns side by side. */
const WIDE = 900;

/** Whether the product does well: how it is used, what is wrong with it, who uses it and
    what others have that it lacks. */
export function HealthTab({
  detail,
  tab,
}: {
  detail: ProductDetail;
  tab: HealthTabId;
}) {
  const page = useRef<HTMLDivElement>(null);
  const wide = useWidth(page, 1200) >= WIDE;
  return (
    <div
      ref={page}
      className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Parts of Health"
          className="flex gap-0.5 p-0.5 max-w-full overflow-x-auto b-no-scrollbar rounded-(--b-radius)"
          style={{ background: "var(--b-cement-200)" }}
        >
          {PAGES.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              onClick={() => openProduct(detail.product.id, { healthTab: id })}
              aria-current={id === tab ? "page" : undefined}
              className="px-3 py-1.5 rounded-(--b-radius-control) text-xs font-medium whitespace-nowrap"
              style={
                id === tab
                  ? {
                      background: "var(--b-white)",
                      color: "var(--b-pitch)",
                      boxShadow: "var(--b-shadow-sm)",
                    }
                  : { color: "var(--b-pitch-600)" }
              }
            >
              {name}
            </button>
          ))}
        </nav>
        <Beside detail={detail} tab={tab} />
      </div>
      {tab === "usage" ? (
        <UsagePage detail={detail} wide={wide} />
      ) : tab === "bugs" ? (
        <BugsPage detail={detail} wide={wide} />
      ) : tab === "sessions" ? (
        <SessionsPage detail={detail} />
      ) : (
        <CompetitorsPage detail={detail} wide={wide} />
      )}
    </div>
  );
}

/** What goes with the page that is open, across from its name. */
function Beside({ detail, tab }: { detail: ProductDetail; tab: HealthTabId }) {
  const mayConnect = useMay("admin");
  const { product, routines } = detail;
  if (tab === "bugs") return <ReportBugButton productId={product.id} />;
  if (tab === "competitors") {
    const routine = routines.find((r) => r.kind === "competitors");
    return routine?.enabled ? (
      <Muted>
        Checked {routine.when.charAt(0).toLowerCase() + routine.when.slice(1)}
      </Muted>
    ) : null;
  }
  // Without numbers the page itself offers it, in the middle.
  const connected =
    tab === "usage" ? product.usage.length > 0 : detail.people.length > 0;
  return mayConnect && connected ? (
    <SendNumbersButton handle={product.handle} />
  ) : null;
}
