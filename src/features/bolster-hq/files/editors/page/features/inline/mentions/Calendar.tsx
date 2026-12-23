import { useEffect, useRef, useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { cn } from "@/shared/lib/cn";
import {
  type Day,
  dateOf,
  dayOf,
  fullDayText,
  monthDays,
  monthsOn,
  plusDays,
  readDay,
} from "./dates";

const STEPS: Record<string, (day: Day) => Day> = {
  ArrowLeft: (day) => plusDays(day, -1),
  ArrowRight: (day) => plusDays(day, 1),
  ArrowUp: (day) => plusDays(day, -7),
  ArrowDown: (day) => plusDays(day, 7),
  PageUp: (day) => monthsOn(day, -1),
  PageDown: (day) => monthsOn(day, 1),
};

/** Picks a day from a month, or by typing one, such as "next friday". */
export function Calendar({
  day,
  onPick,
}: {
  day: Day;
  onPick: (day: Day) => void;
}) {
  const [at, setAt] = useState(day);
  const [typed, setTyped] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const today = dayOf(new Date());
  const days = monthDays(at);
  const said = typed ? readDay(typed, today) : null;

  // The focus goes along with the arrow keys.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${at}"]`)?.focus();
  }, [at]);

  return (
    <div className="p-2">
      <input
        // biome-ignore lint/a11y/noAutofocus: opened to change the day
        autoFocus
        className="b-input w-full px-2.5 py-1.5"
        aria-label="Day"
        placeholder={fullDayText(day)}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          const next = readDay(e.target.value, today);
          if (next) setAt(next);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && said) {
            e.preventDefault();
            onPick(said);
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            grid.current
              ?.querySelector<HTMLElement>(`[data-day="${at}"]`)
              ?.focus();
          }
        }}
      />
      <div className="mt-2 mb-1 flex items-center">
        <span className="flex-1 px-1 font-medium" aria-live="polite">
          {dateOf(at).toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
          })}
        </span>
        <button
          type="button"
          className="b-hover-btn rounded-(--b-radius-control) px-2 py-1 text-xs"
          onClick={() => onPick(today)}
        >
          Today
        </button>
        <button
          type="button"
          className="b-tool"
          aria-label="Month before"
          onClick={() => setAt(monthsOn(at, -1))}
        >
          <FaIcon name="chevronRight" className="h-3 w-3 rotate-180" />
        </button>
        <button
          type="button"
          className="b-tool"
          aria-label="Next month"
          onClick={() => setAt(monthsOn(at, 1))}
        >
          <FaIcon name="chevronRight" className="h-3 w-3" />
        </button>
      </div>
      <div className="b-calendar-row" aria-hidden="true">
        {days.slice(0, 7).map((d) => (
          <span key={d} style={{ color: "var(--b-pitch-500)" }}>
            {dateOf(d).toLocaleDateString(undefined, { weekday: "narrow" })}
          </span>
        ))}
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: its buttons have the focus */}
      <div
        ref={grid}
        className="b-calendar-row"
        onKeyDown={(e) => {
          const step = STEPS[e.key];
          if (!step) return;
          e.preventDefault();
          moved.current = true;
          setAt(step(at));
        }}
      >
        {days.map((d) => (
          <button
            key={d}
            type="button"
            data-day={d}
            // Tab goes to the month once, and the arrows move in it.
            tabIndex={d === at ? 0 : -1}
            aria-label={fullDayText(d)}
            aria-pressed={d === day}
            aria-current={d === today ? "date" : undefined}
            className={cn(
              "b-calendar-day",
              d.slice(0, 7) !== at.slice(0, 7) && "is-outside",
              d === (said ?? day) && "is-chosen",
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
