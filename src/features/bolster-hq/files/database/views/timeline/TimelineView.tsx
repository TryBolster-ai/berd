import { useMemo, useRef } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { RightClickMenu } from "../../../ui/Menu";
import { addDays, asDate, type Zoom } from "../../model";
import { databaseActions } from "../../store/actions";
import { today, weekStart } from "../../store/clock";
import { mineActions, viewKey } from "../../store/mine";
import { Choice } from "../../ui/Choice";
import { useViewHere } from "../../ViewContext";
import { useCards } from "../cards/useCards";
import { dateColumn, datedRows } from "../dated";
import { NeedsColumn } from "../NeedsColumn";
import { NothingHere } from "../NothingHere";
import { GroupLine } from "../table/GroupLine";
import { useLines } from "../table/useLines";
import { DAY_WIDTH, FIRST_DAYS, scaleFor, widthOf } from "./scale";
import { TimelineGrid, TimelineHead } from "./TimelineHead";
import { Track } from "./Track";
import { useTimeScroll } from "./useTimeScroll";
import "../cards/cards.css";
import "../table/lines.css";
import "./timeline.css";

const ZOOMS: { id: Zoom; name: string }[] = [
  { id: "week", name: "Week" },
  { id: "month", name: "Month" },
  { id: "quarter", name: "Quarter" },
  { id: "year", name: "Year" },
];
/** Rows as bars from their first to their last day, one below the other. */
export function TimelineView() {
  const here = useViewHere();
  const by = dateColumn(here);
  if (!by)
    return (
      <NeedsColumn
        type="date"
        text="A timeline needs a column with dates."
        label="Add dates"
        set={(date) => ({ date })}
      />
    );
  return <Timeline by={by} />;
}

function Timeline({ by }: { by: NonNullable<ReturnType<typeof dateColumn>> }) {
  const here = useViewHere();
  const { view, rows, databaseId, inPage, scroller, readOnly, world } = here;
  const { zoom } = view;
  const body = useRef<HTMLDivElement>(null);
  const own = useRef<HTMLDivElement>(null);
  const lines = useLines(body);
  const { entries, handlers } = useCards();
  const key = viewKey(databaseId, view.id);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the world holds all values
  const byRow = useMemo(
    () =>
      new Map(datedRows(rows, by.column, here).dated.map((d) => [d.row.id, d])),
    [rows, by.column, world],
  );
  const scale = useMemo(
    () => scaleFor([...byRow.values()], today(), zoom),
    [byRow, zoom],
  );

  const { seen, goTo } = useTimeScroll({ scale, zoom, inPage, scroller, own });

  const add = (group?: string) => {
    const id = here.addRow({
      group,
      values: by.canMove
        ? {
            [by.column.id]: {
              start: today(),
              end: addDays(today(), FIRST_DAYS[zoom] - 1),
            },
          }
        : {},
    });
    if (id) here.openRow(id);
  };

  const day = DAY_WIDTH[zoom];
  return (
    <div className={inPage ? "b-db-timeline is-in-page" : "b-db-timeline"}>
      <div className="b-db-time-bar">
        <div className="min-w-0 flex-1">
          {rows.length === 0 && <NothingHere />}
        </div>
        {!readOnly && (
          <Choice
            label="Shows"
            className="w-auto!"
            items={ZOOMS}
            value={zoom}
            onChange={(next) =>
              void databaseActions.change(databaseId, {
                do: "view.change",
                id: view.id,
                set: { zoom: next },
              })
            }
          />
        )}
        <button
          type="button"
          className="b-db-line shrink-0"
          onClick={() => goTo(today())}
        >
          Today
        </button>
      </div>
      <RightClickMenu entries={entries}>
        <div
          ref={own}
          className="b-db-time"
          style={
            {
              "--day": `${day}px`,
              "--week-at": `${weekOffset(scale.first) * day}px`,
            } as React.CSSProperties
          }
          {...handlers}
        >
          <div className="b-db-time-all" style={{ width: widthOf(scale) }}>
            <TimelineHead scale={scale} seen={seen} />
            <TimelineGrid scale={scale} />
            <div ref={body}>
              <div aria-hidden="true" style={{ height: lines.before }} />
              {lines.shown.map(({ line, index }) => {
                if (line.kind === "totals") return null;
                if (line.kind === "group")
                  return (
                    <GroupLine
                      key={line.key}
                      name={line.group.key}
                      count={line.group.rows.length}
                      isClosed={line.isClosed}
                      onToggle={() =>
                        mineActions.toggleGroup(key, line.group.key)
                      }
                      onAdd={() => add(line.group.key)}
                    />
                  );
                if (line.kind === "add")
                  return (
                    <button
                      key={line.key}
                      type="button"
                      className="b-db-new"
                      onClick={() => add(line.group)}
                    >
                      <FaIcon name="plus" className="h-3 w-3" />
                      New
                    </button>
                  );
                return (
                  <Track
                    key={line.key}
                    index={index}
                    row={line.row}
                    item={byRow.get(line.row.id)}
                    by={by}
                    scale={scale}
                    seen={seen}
                    onGo={goTo}
                  />
                );
              })}
              <div aria-hidden="true" style={{ height: lines.after }} />
            </div>
          </div>
        </div>
      </RightClickMenu>
      {lines.left > 0 && (
        <button
          type="button"
          className="b-db-line b-db-quiet"
          onClick={lines.showMore}
        >
          <FaIcon name="chevronDown" className="h-3 w-3" />
          Show {lines.left} more
        </button>
      )}
    </div>
  );
}

/** Days until the first week starts, for the lines between weeks. */
const weekOffset = (first: string) =>
  (weekStart() - asDate(first).getDay() + 7) % 7;
