import { useRef } from "react";
import { FaIcon } from "../../components/FaIcon";
import { Muted } from "../parts";
import type { HealthTab as HealthTabId, ProductDetail } from "../types";
import { openProduct } from "../useProducts";
import { BugsPage } from "./BugsPage";
import { CompetitorsPage } from "./CompetitorsPage";
import { ReportBugButton } from "./ReportBugDialog";
import { SessionsPage } from "./SessionsPage";
import { UsagePage } from "./UsagePage";
import { useWidth } from "./useWidth";

/** The least room for two columns side by side. */
const WIDE = 900;

const SUB_TITLE: Record<Exclude<HealthTabId, "usage">, string> = {
  bugs: "Bugs",
  sessions: "Customer sessions",
  competitors: "Competitors",
};

/** Product Overview (usage, releases, Master spec & Master design, north star, open bugs)
    and its focused sub-pages (bugs, sessions, competitors). */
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
      className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:px-7 sm:py-5 space-y-4"
    >
      {tab !== "usage" && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                openProduct(detail.product.id, {
                  tab: "health",
                  healthTab: "usage",
                })
              }
              className="b-btn b-btn-secondary"
            >
              <FaIcon name="arrowLeft" className="w-3 h-3" />
              Overview
            </button>
            <h2 className="b-h text-base">{SUB_TITLE[tab]}</h2>
          </div>
          <Beside detail={detail} tab={tab} />
        </div>
      )}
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

/** What goes with the sub-page that is open, across from its name. */
function Beside({ detail, tab }: { detail: ProductDetail; tab: HealthTabId }) {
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
  return null;
}
