import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { PageNeeds } from "../../apps/AppNeeds";
import { FaIcon } from "../../components/FaIcon";
import { Muted, Section } from "../parts";
import type { ProductDetail } from "../types";
import { BolsterEmpty } from "./BolsterEmpty";
import { NorthStarCard } from "./NorthStarCard";
import { OpenBugsCard } from "./OpenBugsCard";
import { ReleaseList } from "./ReleaseList";
import { UsageChart } from "./UsageChart";
import { UsageTiles } from "./UsageTiles";
import { chartWeeks, splitReleases } from "./weeks";

export function UsagePage({
  detail,
  wide,
}: {
  detail: ProductDetail;
  wide: boolean;
}) {
  const { product } = detail;
  const now = new Date();
  if (!product.usage.length)
    return (
      <>
        <NotMeasuredYet />
        <OpenBugsCard detail={detail} />
      </>
    );
  return (
    <>
      {/* Without it the graph stopped in some week, and nothing said why. */}
      <PageNeeds page="usage" />
      <div className={cn("grid gap-3", wide ? "grid-cols-4" : "grid-cols-2")}>
        <UsageTiles product={product} now={now} />
      </div>
      <UsageOverTime detail={detail} wide={wide} now={now} />
      <div className={cn("grid gap-4", wide && "grid-cols-2")}>
        <NorthStarCard product={product} now={now} />
        <OpenBugsCard detail={detail} />
      </div>
    </>
  );
}

/** Bugs are not usage, so they still show under this. */
function NotMeasuredYet() {
  return (
    <BolsterEmpty>
      <span
        className="block font-medium mb-1"
        style={{ color: "var(--b-pitch)" }}
      >
        Not measured
      </span>
      Usage starts to show once the first pull request, the count, is with
      customers and Bolster's server sends the numbers here.
    </BolsterEmpty>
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
      title="Usage over time"
      help="Each number marks the day a change reached customers. Each little bug is one bug, red while it is open."
      end={
        <span className="b-btn b-btn-secondary outline-(--b-focus) has-[select:focus-visible]:outline-2">
          <FaIcon name="calendar" className="w-3.5 h-3.5" />
          <select
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            aria-label="How far back the graph goes"
            className="bg-transparent outline-none cursor-pointer"
          >
            {LENGTHS.map((n) => (
              <option key={n} value={n}>
                {n} weeks
              </option>
            ))}
          </select>
        </span>
      }
    >
      <div
        className={cn(
          "grid gap-7",
          wide
            ? "grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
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
