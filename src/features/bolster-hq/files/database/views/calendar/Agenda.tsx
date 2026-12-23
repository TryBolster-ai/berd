import { useEffect, useRef } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { asDate } from "../../model";
import { today } from "../../store/clock";
import { useViewHere } from "../../ViewContext";
import { type Dated, dateColumn } from "../dated";
import { Entry } from "./Entry";

/** A calendar on a phone: the days with something on them below each other, because a
    day in a grid would be too narrow to read. */
export function Agenda({
  days,
  dated,
  onAdd,
}: {
  days: string[];
  dated: Dated[];
  onAdd: (day: string) => void;
}) {
  const here = useViewHere();
  const by = dateColumn(here);
  const now = today();
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => at.current?.scrollIntoView({ block: "center" }), []);
  if (!by) return null;
  const shown = days
    .map((day) => ({
      day,
      items: dated.filter((d) => d.from <= day && d.to >= day),
    }))
    .filter(({ day, items }) => items.length > 0 || day === now);
  return (
    <div className="b-db-agenda">
      {shown.map(({ day, items }) => (
        <section key={day} ref={day === now ? at : undefined}>
          <header>
            <time
              dateTime={day}
              aria-current={day === now ? "date" : undefined}
            >
              {asDate(day).toLocaleDateString(undefined, {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}
            </time>
            {!here.readOnly && (
              <button
                type="button"
                className="b-tool"
                aria-label="Add on this day"
                onClick={() => onAdd(day)}
              >
                <FaIcon name="plus" className="h-3 w-3" />
              </button>
            )}
          </header>
          {items.map((d) => (
            <Entry key={d.row.id} row={d.row} column={by.column} />
          ))}
          {items.length === 0 && (
            <p className="b-db-quiet text-xs">Nothing today</p>
          )}
        </section>
      ))}
      {shown.length === 0 && (
        <p className="b-db-empty">Nothing in this month</p>
      )}
    </div>
  );
}
