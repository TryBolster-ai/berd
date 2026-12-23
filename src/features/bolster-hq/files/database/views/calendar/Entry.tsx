import { cn } from "@/shared/lib/cn";
import type { HqFile } from "../../../types";
import { CellView, RowTitle } from "../../cells/CellView";
import { saveCell } from "../../cells/saveCell";
import {
  type Column,
  type DateValue,
  dayOf,
  daysBetween,
  isTime,
  TITLE,
} from "../../model";
import { locale, today } from "../../store/clock";
import { startDrag } from "../../ui/drag";
import { useViewHere, type ViewHere } from "../../ViewContext";
import { type Dated, moveDays, setEnds } from "../dated";
import type { Placed } from "./weekLayout";

/** Alt and an arrow key do the same as dragging. */
const MOVES: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

const clockOf = (text: string) =>
  new Date(text).toLocaleTimeString(locale(), {
    hour: "numeric",
    minute: "2-digit",
  });

/** A row in a calendar, on one day or over several. */
export function Entry({
  row,
  column,
  placed,
}: {
  row: HqFile;
  column: Column;
  /** Left out in a list, where it lies on no day. */
  placed?: Placed<Dated>;
}) {
  const here = useViewHere();
  const { columns, world, readOnly, openRow, openId } = here;
  const value = world.value(row, column) as DateValue | null;
  const canMove = !readOnly && column.type === "date";
  const time = value && isTime(value.start) ? clockOf(value.start) : null;
  const more = columns.flatMap((c) => {
    const is = [TITLE, column.id].includes(c.id) ? null : world.value(row, c);
    return is === null || is === undefined ? [] : [{ column: c, value: is }];
  });
  return (
    // biome-ignore lint/a11y/useSemanticElements: links can be in it, which a button cannot have
    <div
      role="button"
      tabIndex={0}
      data-row={row.id}
      aria-label={[
        row.title || "Untitled",
        time,
        value && world.text(row, column),
      ]
        .filter(Boolean)
        .join(", ")}
      className={cn(
        "b-db-entry",
        openId === row.id && "is-open",
        placed?.isCutLeft && "is-cut-left",
        placed?.isCutRight && "is-cut-right",
      )}
      style={
        placed && {
          gridColumn: `${placed.first + 1} / ${placed.last + 2}`,
          gridRow: placed.lane + 2,
        }
      }
      onClick={() => openRow(row.id)}
      onPointerDown={(e) => canMove && dragToDay(e, here, column, row, value)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        const days = e.altKey && canMove ? MOVES[e.key] : undefined;
        if (days) {
          e.preventDefault();
          if (value) moveDays(here, column, { row, value }, days);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openRow(row.id);
        }
      }}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {time && <span className="b-db-quiet shrink-0 text-xs">{time}</span>}
        <RowTitle row={row} />
      </span>
      {more.map((m) => (
        <span
          key={m.column.id}
          className="b-db-card-value"
          title={m.column.name}
        >
          <CellView row={row} column={m.column} world={world} />
        </span>
      ))}
      {canMove && placed && !placed.isCutRight && (
        <span
          aria-hidden="true"
          className="b-db-entry-end"
          onPointerDown={(e) => {
            e.stopPropagation();
            startDrag<string>(e, {
              look: e.currentTarget,
              landing: (x, y) => dayUnder(x, y),
              onDrop: (day) => setEnds(here, column, placed.item, { to: day }),
            });
          }}
        />
      )}
    </div>
  );
}

const dayUnder = (x: number, y: number) => {
  const cell = [
    ...document.querySelectorAll<HTMLElement>("[data-calendar] [data-day]"),
  ].find((el) => {
    const b = el.getBoundingClientRect();
    return x >= b.left && x < b.right && y >= b.top && y < b.bottom;
  });
  if (!cell) return null;
  const { left, top, width, height } = cell.getBoundingClientRect();
  return {
    spot: cell.dataset.day ?? today(),
    mark: { left, top, width, height },
    isBox: true,
  };
};

/** It moves by as many days as the pointer did, so that something long can be taken
    anywhere. One without a date gets the day it lands on. */
function dragToDay(
  e: React.PointerEvent<HTMLElement>,
  here: ViewHere,
  column: Column,
  row: HqFile,
  value: DateValue | null,
) {
  const from = value && dayUnder(e.clientX, e.clientY)?.spot;
  startDrag<string>(e, {
    look: e.currentTarget,
    landing: dayUnder,
    onDrop: (day) => {
      if (value)
        moveDays(
          here,
          column,
          { row, value },
          daysBetween(from ?? dayOf(value.start), day),
        );
      else void saveCell(here.databaseId, row, column, { start: day });
    },
  });
}
