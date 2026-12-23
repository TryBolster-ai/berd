import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import { addDays, addTo, asDate, daysBetween, startOf } from "../model";
import { locale, today, weekStart } from "../store/clock";

const STEPS: Record<string, (day: string) => string> = {
  ArrowLeft: (d) => addDays(d, -1),
  ArrowRight: (d) => addDays(d, 1),
  ArrowUp: (d) => addDays(d, -7),
  ArrowDown: (d) => addDays(d, 7),
  PageUp: (d) => addTo(d, -1, "months"),
  PageDown: (d) => addTo(d, 1, "months"),
};

/** The weeks that a month is in, from the first day of the first one. */
export function weeksOf(day: string, first = weekStart()): string[][] {
  const month = startOf(day, "month");
  const from = startOf(month, "week", first);
  const next = addTo(month, 1, "months");
  const weeks = Math.ceil(daysBetween(from, next) / 7);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => addDays(from, w * 7 + d)),
  );
}

export const monthName = (day: string) =>
  asDate(day).toLocaleDateString(locale(), { month: "long", year: "numeric" });

/** A month to pick a day from, or a first and a last one. */
export function MonthGrid({
  from,
  to,
  onPick,
}: {
  from: string | null;
  to: string | null;
  onPick: (day: string) => void;
}) {
  const [at, setAt] = useState(from ?? today());
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const now = today();
  const month = startOf(at, "month");

  // A day that was typed or picked elsewhere comes into sight.
  useEffect(() => {
    if (from) setAt(from);
  }, [from]);
  // The focus goes along with the arrow keys.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${at}"]`)?.focus();
  }, [at]);

  const last = to ?? from;
  const isIn = (d: string) => Boolean(from && last && d >= from && d <= last);
  return (
    <div>
      <div className="mb-1 flex items-center">
        <span className="flex-1 px-1.5 font-medium" aria-live="polite">
          {monthName(at)}
        </span>
        <button
          type="button"
          className="b-tool"
          aria-label="Month before"
          onClick={() => setAt(addTo(month, -1, "months"))}
        >
          <FaIcon name="chevronRight" className="h-3 w-3 rotate-180" />
        </button>
        <button
          type="button"
          className="b-tool"
          aria-label="Next month"
          onClick={() => setAt(addTo(month, 1, "months"))}
        >
          <FaIcon name="chevronRight" className="h-3 w-3" />
        </button>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: its buttons have the focus */}
      <div
        ref={grid}
        className="b-db-month"
        onKeyDown={(e) => {
          const step = STEPS[e.key];
          if (!step) return;
          e.preventDefault();
          moved.current = true;
          setAt(step(at));
        }}
      >
        {weeksOf(at)[0].map((d) => (
          <span key={d} aria-hidden="true" className="b-db-quiet text-xs">
            {asDate(d).toLocaleDateString(locale(), { weekday: "narrow" })}
          </span>
        ))}
        {weeksOf(at)
          .flat()
          .map((d) => (
            <button
              key={d}
              type="button"
              data-day={d}
              // Tab goes to the month once, and the arrows move in it.
              tabIndex={d === at ? 0 : -1}
              aria-label={asDate(d).toLocaleDateString(locale(), {
                dateStyle: "full",
              })}
              aria-pressed={isIn(d)}
              aria-current={d === now ? "date" : undefined}
              className={cn(
                startOf(d, "month") !== month && "is-outside",
                isIn(d) && "is-in",
                (d === from || d === last) && "is-end",
              )}
              onClick={() => onPick(d)}
            >
              {Number(d.slice(8))}
            </button>
          ))}
      </div>
    </div>
  );
}
