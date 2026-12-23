import { FaIcon } from "../../../../components/FaIcon";
import type { HqFile } from "../../../types";
import { RowTitle } from "../../cells/CellView";
import { saveCell } from "../../cells/saveCell";
import { addDays } from "../../model";
import { today } from "../../store/clock";
import { useViewHere } from "../../ViewContext";
import type { dateColumn, datedRows } from "../dated";
import { Bar } from "./Bar";
import { dayAt, FIRST_DAYS, type Scale } from "./scale";

type Dated = ReturnType<typeof datedRows>["dated"][number];
interface Days {
  from: string;
  to: string;
}

/** The line of one row: its bar, or the days to put it on when it has no date. */
export function Track({
  row,
  index,
  item,
  by,
  scale,
  seen,
  onGo,
}: {
  row: HqFile;
  /** Its place among all lines, for the one that measures them. */
  index: number;
  item: Dated | undefined;
  by: NonNullable<ReturnType<typeof dateColumn>>;
  scale: Scale;
  seen: Days;
  onGo: (day: string) => void;
}) {
  return (
    <div data-index={index} className="b-db-track">
      {item ? (
        <>
          <Bar
            item={item}
            column={by.column}
            scale={scale}
            canMove={by.canMove}
          />
          <Away item={item} seen={seen} onGo={() => onGo(item.from)} />
        </>
      ) : (
        <Undated row={row} by={by} scale={scale} />
      )}
    </div>
  );
}

function Undated({
  row,
  by,
  scale,
}: Pick<Parameters<typeof Track>[0], "row" | "by" | "scale">) {
  const { databaseId, view } = useViewHere();
  return (
    <button
      type="button"
      className="b-db-undated"
      disabled={!by.canMove}
      aria-label={`Give ${row.title || "Untitled"} a date`}
      onClick={(e) => {
        const { left } = e.currentTarget.getBoundingClientRect();
        // From the keyboard there is no place, so it is today.
        const start = e.detail === 0 ? today() : dayAt(scale, e.clientX - left);
        void saveCell(databaseId, row, by.column, {
          start,
          end: addDays(start, FIRST_DAYS[view.zoom] - 1),
        });
      }}
    >
      <span>
        <RowTitle row={row} />
        <span className="b-db-quiet text-xs">
          {by.canMove ? "Click a day to plan it" : "No date"}
        </span>
      </span>
    </button>
  );
}

/** For a bar that is off the screen, its name with an arrow to it. */
function Away({
  item,
  seen,
  onGo,
}: {
  item: Dated;
  seen: Days;
  onGo: () => void;
}) {
  const isLeft = item.to < seen.from;
  if (!isLeft && item.from <= seen.to) return null;
  return (
    <button
      type="button"
      className={isLeft ? "b-db-away is-left" : "b-db-away is-right"}
      onClick={onGo}
    >
      {isLeft && <FaIcon name="arrowLeft" className="h-3 w-3" />}
      <RowTitle row={item.row} />
      {!isLeft && <FaIcon name="arrowRight" className="h-3 w-3" />}
    </button>
  );
}
