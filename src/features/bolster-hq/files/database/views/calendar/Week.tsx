import { useMemo, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../../components/FaIcon";
import { asDate, type Column } from "../../model";
import { today } from "../../store/clock";
import { useViewHere } from "../../ViewContext";
import type { Dated } from "../dated";
import { Entry } from "./Entry";
import { hiddenOn, layWeek } from "./weekLayout";

/** More than this makes a month too long to look over. */
const LINES = 5;

/** One week of a month, with what is on its days. */
export function Week({
  week,
  month,
  dated,
  by,
  isTall,
  onAdd,
}: {
  week: string[];
  /** Days of other months are paler. */
  month: string | null;
  dated: Dated[];
  by: { column: Column; canMove: boolean };
  isTall: boolean;
  onAdd: (day: string) => void;
}) {
  const { readOnly } = useViewHere();
  const [showsAll, setShowsAll] = useState(isTall);
  const placed = useMemo(() => layWeek(week, dated), [week, dated]);
  const lines = showsAll ? Number.POSITIVE_INFINITY : LINES;
  const hidden = hiddenOn(placed, lines);
  const now = today();
  return (
    <div className={cn("b-db-week", isTall && "is-tall")}>
      <div className="b-db-days">
        {week.map((day) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: the button in it does the same
          <div
            key={day}
            data-day={day}
            className={cn(
              "b-db-day",
              month && !day.startsWith(month) && "is-outside",
            )}
            onDoubleClick={() => !readOnly && onAdd(day)}
          >
            {!readOnly && (
              <button
                type="button"
                className="b-tool"
                aria-label={`Add on ${dayName(day)}`}
                onClick={() => onAdd(day)}
              >
                <FaIcon name="plus" className="h-3 w-3" />
              </button>
            )}
            <time
              dateTime={day}
              aria-current={day === now ? "date" : undefined}
              title={dayName(day)}
            >
              {Number(day.slice(8))}
            </time>
          </div>
        ))}
      </div>
      {placed
        .filter((p) => p.lane < lines)
        .map((p) => (
          <Entry
            key={p.item.row.id}
            row={p.item.row}
            column={by.column}
            placed={p}
          />
        ))}
      {hidden.map(
        (count, i) =>
          count > 0 && (
            <button
              key={week[i]}
              type="button"
              className="b-db-day-more"
              style={{ gridColumn: i + 1, gridRow: LINES + 2 }}
              onClick={() => setShowsAll(true)}
            >
              {count} more
            </button>
          ),
      )}
    </div>
  );
}

const dayName = (day: string) =>
  asDate(day).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
