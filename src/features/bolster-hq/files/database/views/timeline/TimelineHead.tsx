import type { RefObject } from "react";
import { locale, today, weekStart } from "../../store/clock";
import { DAY_WIDTH, leftOf, marksOf, type Scale } from "./scale";

/** The names of months and days, which stay in sight. */
export function TimelineHead({
  scale,
  seen,
}: {
  scale: Scale;
  /** The days on screen. */
  seen: { from: string; to: string };
}) {
  const { large, small } = marksOf(
    scale,
    seen.from,
    seen.to,
    locale(),
    weekStart(),
  );
  const now = today();
  return (
    <div className="b-db-time-head" aria-hidden="true">
      {large.map((m) => (
        <span
          key={m.day}
          className="is-large"
          style={{ left: m.left, width: m.width }}
        >
          <span>{m.text}</span>
        </span>
      ))}
      {small.map((m) => (
        <span
          key={m.day}
          className={m.day === now ? "is-small is-today" : "is-small"}
          style={{ left: m.left, width: m.width }}
        >
          <span>{m.text}</span>
        </span>
      ))}
    </div>
  );
}

/** Lines down through all rows, and one for today. */
export function TimelineGrid({
  scale,
  top,
}: {
  scale: Scale;
  top?: RefObject<HTMLDivElement | null>;
}) {
  const day = DAY_WIDTH[scale.zoom];
  return (
    <div ref={top} className="b-db-time-grid" aria-hidden="true">
      <span
        className="b-db-today"
        style={{ left: leftOf(scale, today()) + day / 2 }}
      />
    </div>
  );
}
