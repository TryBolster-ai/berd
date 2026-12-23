import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { HqDialog } from "../../components/HqDialog";
import { plural } from "../parts";
import type { ProductDetail } from "../types";
import { BugDetails } from "./BugDetails";
import { BugsToFix } from "./BugsToFix";
import { daysToFix, fixesThisWeek, isOpen } from "./bugs";
import { ClosedBugs } from "./ClosedBugs";
import { Tile } from "./Tile";
import { NOT_MEASURED } from "./words";

export function BugsPage({
  detail,
  wide,
}: {
  detail: ProductDetail;
  wide: boolean;
}) {
  const { bugs } = detail;
  const now = new Date();
  const open = bugs.filter(isOpen);
  const [openedId, setOpenedId] = useState<string | null>(null);
  // Beside the list there is always one to read, the first to fix unless another was
  // opened. A dialog only opens when someone asks for it.
  const opened =
    bugs.find((b) => b.id === openedId) ?? (wide ? open[0] : undefined);
  const details = opened && (
    <BugDetails key={opened.id} bug={opened} detail={detail} />
  );
  const nextOnly = open.filter((b) => b.nextOnly).length;
  const took = daysToFix(bugs);

  return (
    <>
      <div className={cn("grid gap-3", wide ? "grid-cols-4" : "grid-cols-2")}>
        <Tile
          value={String(open.length)}
          label="Open bugs"
          note={
            nextOnly
              ? `${nextOnly} of them only on the next version`
              : undefined
          }
        />
        <Tile
          value={String(open.filter((b) => b.stopsWork).length)}
          label="Stops people working"
          note="Always fixed first"
        />
        <Tile
          value={String(fixesThisWeek(bugs, now))}
          label="Fixes this week"
          note="Up to 3 a week, plus anything urgent"
        />
        <Tile
          value={took ? plural(took.days, "day") : NOT_MEASURED}
          label="From report to fixed"
          note={
            took
              ? took.of > 1
                ? `The middle of the last ${took.of}`
                : "The only one so far"
              : "Nothing was fixed yet"
          }
        />
      </div>
      <div
        className={cn(
          "grid gap-4 items-start",
          wide && opened
            ? "grid-cols-[minmax(0,1fr)_minmax(0,min(416px,38%))]"
            : "grid-cols-[minmax(0,1fr)]",
        )}
      >
        <div className="space-y-4 min-w-0">
          <BugsToFix
            bugs={open}
            changes={detail.changes}
            openedId={opened?.id}
            onOpen={setOpenedId}
            now={now}
          />
          <ClosedBugs
            title="Fixed"
            bugs={bugs.filter((b) => b.status === "fixed")}
            onOpen={setOpenedId}
          />
          <ClosedBugs
            title="Not a bug"
            bugs={bugs.filter((b) => b.status === "not_a_bug")}
            onOpen={setOpenedId}
          />
        </div>
        {wide && opened && <aside className="b-card p-5">{details}</aside>}
      </div>
      {!wide && opened && (
        <HqDialog title="Bug" onClose={() => setOpenedId(null)}>
          {details}
        </HqDialog>
      )}
    </>
  );
}
