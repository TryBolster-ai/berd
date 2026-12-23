import { useMemo, useState } from "react";
import { RightClickMenu } from "../../../ui/Menu";
import { addDays, addTo, startOf } from "../../model";
import { databaseActions } from "../../store/actions";
import { today, weekStart } from "../../store/clock";
import { useWidth } from "../../../ui/useWidth";
import { monthName, weeksOf } from "../../ui/MonthGrid";
import { useViewHere } from "../../ViewContext";
import { useCards } from "../cards/useCards";
import { dateColumn, datedRows } from "../dated";
import { NeedsColumn } from "../NeedsColumn";
import { Agenda } from "./Agenda";
import { CalendarBar } from "./CalendarBar";
import { Week } from "./Week";
import "./calendar.css";

/** Narrower than this, a day has no room for a name. */
const NARROW = 620;

/** Rows on the days they are planned for. */
export function CalendarView() {
  const here = useViewHere();
  const { view, rows, databaseId, addRow, openRow } = here;
  const [day, setDay] = useState(today);
  const [box, width] = useWidth<HTMLDivElement>();
  const { entries, handlers } = useCards();
  const by = dateColumn(here);
  const isWeek = view.zoom === "week";
  const weeks = useMemo(() => {
    const first = startOf(day, "week", weekStart());
    return isWeek
      ? [Array.from({ length: 7 }, (_, i) => addDays(first, i))]
      : weeksOf(day);
  }, [day, isWeek]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the world holds all values
  const found = useMemo(
    () => (by ? datedRows(rows, by.column, here) : null),
    [rows, by?.column, here.world],
  );
  if (!by || !found)
    return (
      <NeedsColumn
        type="date"
        text="A calendar needs a column with a date."
        label="Add a date"
        set={(date) => ({ date })}
      />
    );

  const add = (on: string) => {
    const id = addRow(
      by.column.type === "date"
        ? { values: { [by.column.id]: { start: on } } }
        : {},
    );
    if (id) openRow(id);
  };
  const month = isWeek ? null : startOf(day, "month").slice(0, 7);
  return (
    <div ref={box} className="b-db-calendar">
      <CalendarBar
        title={monthName(day)}
        isWeek={isWeek}
        undated={found.undated}
        column={by.column}
        onStep={(by) => setDay(addTo(day, by, isWeek ? "weeks" : "months"))}
        onToday={() => setDay(today())}
        onWeek={(week) =>
          void databaseActions.change(databaseId, {
            do: "view.change",
            id: view.id,
            set: { zoom: week ? "week" : "month" },
          })
        }
      />
      <RightClickMenu entries={entries}>
        <div data-calendar="" {...handlers}>
          {width > 0 && width < NARROW ? (
            <Agenda
              days={weeks.flat().filter((d) => !month || d.startsWith(month))}
              dated={found.dated}
              onAdd={add}
            />
          ) : (
            <>
              <div className="b-db-weekdays" aria-hidden="true">
                {weeks[0].map((d) => (
                  <span key={d}>{weekday(d)}</span>
                ))}
              </div>
              {weeks.map((week) => (
                <Week
                  key={week[0]}
                  week={week}
                  month={month}
                  dated={found.dated}
                  by={by}
                  isTall={isWeek}
                  onAdd={add}
                />
              ))}
            </>
          )}
        </div>
      </RightClickMenu>
    </div>
  );
}

const weekday = (day: string) =>
  new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: "short" });
