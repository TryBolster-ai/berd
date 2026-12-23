import { FaIcon } from "../../components/FaIcon";
import { day, Empty, Muted, Pill, Section } from "../parts";
import type { ProductDetail } from "../types";
import { openProduct } from "../useProducts";
import { BugStatus } from "./BugStatus";
import { fixDay, isOpen, whoItHits } from "./bugs";

/** The first bugs to fix, beside how the product is used. */
export function OpenBugsCard({
  detail: { product, bugs, changes },
}: {
  detail: ProductDetail;
}) {
  const open = bugs.filter(isOpen);
  return (
    <Section
      title={
        <>
          Bugs <Pill>{open.length} open</Pill>
        </>
      }
      end={
        <button
          type="button"
          onClick={() => openProduct(product.id, { healthTab: "bugs" })}
          className="b-btn b-btn-secondary"
        >
          See all bugs
        </button>
      }
    >
      {open.length ? (
        <ul className="divide-y divide-(--b-line-card)">
          {open.slice(0, 3).map((bug) => (
            <li
              key={bug.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
            >
              <FaIcon
                name="bug"
                className="w-4 h-4 shrink-0"
                style={{ color: "var(--b-danger-ink)" }}
              />
              <div className="flex-1 min-w-40">
                <p
                  className="text-sm font-medium break-words"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {bug.title}
                </p>
                <Muted className="block">
                  {bug.nextOnly ? "Next version only" : whoItHits(bug)} · since{" "}
                  {day(bug.reportedAt)}
                </Muted>
              </div>
              {bug.fixBy && (
                <Muted>
                  Fix by {fixDay(bug, new Date()).replace("Today", "today")}
                </Muted>
              )}
              <BugStatus bug={bug} changes={changes} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No open bugs. New ones show here as they are reported.</Empty>
      )}
    </Section>
  );
}
