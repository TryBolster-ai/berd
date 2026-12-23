import { FaIcon } from "../../../../components/FaIcon";
import type { HqFile } from "../../../types";
import { Popup } from "../../../ui/Menu";
import type { Column } from "../../model";
import { Choice } from "../../ui/Choice";
import { useViewHere } from "../../ViewContext";
import { Entry } from "./Entry";

/** The month on screen, the way to others, and the rows that have no date yet. */
export function CalendarBar({
  title,
  isWeek,
  undated,
  column,
  onStep,
  onToday,
  onWeek,
}: {
  title: string;
  isWeek: boolean;
  undated: HqFile[];
  column: Column;
  onStep: (by: 1 | -1) => void;
  onToday: () => void;
  onWeek: (week: boolean) => void;
}) {
  const { readOnly } = useViewHere();
  const what = isWeek ? "week" : "month";
  return (
    <div className="b-db-calendar-bar">
      <h2 className="b-h min-w-0 flex-1 truncate text-lg" aria-live="polite">
        {title}
      </h2>
      {undated.length > 0 && (
        <Popup
          align="end"
          trigger={
            <button type="button" className="b-db-line b-db-quiet shrink-0">
              {undated.length} without a date
            </button>
          }
        >
          <div className="w-64 space-y-1 p-1">
            <p className="b-db-quiet px-1 pb-1 text-xs">
              {readOnly || column.type !== "date"
                ? "These have no date"
                : "Drag one to a day"}
            </p>
            {undated.slice(0, 100).map((row) => (
              <Entry key={row.id} row={row} column={column} />
            ))}
          </div>
        </Popup>
      )}
      {!readOnly && (
        <Choice
          label="Shows"
          className="w-auto!"
          items={[
            { id: "month", name: "Month" },
            { id: "week", name: "Week" },
          ]}
          value={isWeek ? "week" : "month"}
          onChange={(id) => onWeek(id === "week")}
        />
      )}
      <button
        type="button"
        className="b-tool"
        aria-label={`The ${what} before`}
        onClick={() => onStep(-1)}
      >
        <FaIcon name="chevronRight" className="h-3 w-3 rotate-180" />
      </button>
      <button type="button" className="b-db-line shrink-0" onClick={onToday}>
        Today
      </button>
      <button
        type="button"
        className="b-tool"
        aria-label={`The ${what} after`}
        onClick={() => onStep(1)}
      >
        <FaIcon name="chevronRight" className="h-3 w-3" />
      </button>
    </div>
  );
}
