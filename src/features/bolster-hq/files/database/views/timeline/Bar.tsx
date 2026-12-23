import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { CellView, RowTitle } from "../../cells/CellView";
import { addDays, type Column, dateText, TITLE } from "../../model";
import { locale } from "../../store/clock";
import { pull } from "../../ui/pull";
import { useViewHere } from "../../ViewContext";
import { type Dated, moveDays, setEnds } from "../dated";
import { DAY_WIDTH, leftOf, type Scale } from "./scale";

type Part = "all" | "from" | "to";
const STARTS_AT = 4;
/** About as wide as a letter is, to tell whether a name fits in its bar. */
const LETTER = 7.5;

/** A row on the timeline, from its first to its last day. Pulling it moves it, and
    pulling an end makes it longer or shorter. */
export function Bar({
  item,
  column,
  scale,
  canMove,
}: {
  item: Dated;
  column: Column;
  scale: Scale;
  canMove: boolean;
}) {
  const here = useViewHere();
  const { openRow, openId, columns, world } = here;
  const [pulled, setPulled] = useState<{ part: Part; days: number } | null>(
    null,
  );
  const day = DAY_WIDTH[scale.zoom];
  const { row } = item;

  const from =
    pulled && pulled.part !== "to"
      ? addDays(item.from, pulled.days)
      : item.from;
  const to =
    pulled && pulled.part !== "from" ? addDays(item.to, pulled.days) : item.to;
  const left = leftOf(scale, from < to ? from : to);
  const width = Math.abs(leftOf(scale, to) - leftOf(scale, from)) + day;

  const start = (part: Part) => (down: React.PointerEvent<HTMLElement>) => {
    if (!canMove || down.pointerType === "touch") return;
    down.stopPropagation();
    let hasMoved = false;
    const daysIn = (x: number) => Math.round(x / day);
    pull(down, {
      onMove: (x) => {
        hasMoved ||= Math.abs(x) > STARTS_AT;
        if (hasMoved) setPulled({ part, days: daysIn(x) });
      },
      onEnd: (x, _y, isDone) => {
        setPulled(null);
        const days = daysIn(x);
        if (!isDone) return;
        if (!hasMoved) {
          if (part === "all") openRow(row.id);
        } else if (part === "all") moveDays(here, column, item, days);
        else if (part === "from")
          setEnds(here, column, item, { from: addDays(item.from, days) });
        else setEnds(here, column, item, { to: addDays(item.to, days) });
      },
    });
  };

  const values = columns.flatMap((c) => {
    const is = [TITLE, column.id].includes(c.id) ? null : world.value(row, c);
    return is === null || is === undefined ? [] : [{ column: c, value: is }];
  });
  const when = dateText(
    { start: from, ...(to !== from && { end: to }) },
    { locale: locale() },
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: links can be in it, which a button cannot have
    <div
      role="button"
      tabIndex={0}
      data-row={row.id}
      aria-label={`${row.title || "Untitled"}, ${when}`}
      title={when}
      className={cn(
        "b-db-span",
        canMove && "can-move",
        pulled && "is-pulled",
        width < row.title.length * LETTER + 24 && "is-short",
        openId === row.id && "is-open",
      )}
      style={{ left, width }}
      onPointerDown={start("all")}
      onClick={(e) => {
        // The mouse is done when it lets go. This is for touch and what cannot move.
        if (!canMove || (e.nativeEvent as PointerEvent).pointerType === "touch")
          openRow(row.id);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (by && e.altKey && canMove) {
          e.preventDefault();
          if (e.shiftKey)
            setEnds(here, column, item, { to: addDays(item.to, by) });
          else moveDays(here, column, item, by);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openRow(row.id);
        }
      }}
    >
      {canMove && (
        <>
          <span
            aria-hidden="true"
            className="b-db-span-end is-from"
            onPointerDown={start("from")}
          />
          <span
            aria-hidden="true"
            className="b-db-span-end is-to"
            onPointerDown={start("to")}
          />
        </>
      )}
      <span className="b-db-span-text">
        <RowTitle row={row} />
        {pulled ? (
          <span className="b-db-quiet shrink-0 text-xs">{when}</span>
        ) : (
          values.map((v) => (
            <span key={v.column.id} className="b-db-card-value shrink-0">
              <CellView row={row} column={v.column} world={world} />
            </span>
          ))
        )}
      </span>
    </div>
  );
}
