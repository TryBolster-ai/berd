import { useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../../components/FaIcon";
import { ColumnMenu } from "../../columns/ColumnMenu";
import { NewColumn } from "../../columns/NewColumn";
import type { Column } from "../../model";
import { databaseActions } from "../../store/actions";
import { Anchored } from "../../ui/Anchored";
import { dragInList } from "../../ui/drag";
import { pull } from "../../ui/pull";
import { TYPES } from "../../ui/icons";
import { useViewHere } from "../../ViewContext";
import { isHead } from "./roles";
import { cellWidth, NARROWEST, shownWidth, widthOf, widthVar } from "./widths";

/** The name of a column. A click opens what can be done with it, pulling it moves it,
    and its right edge makes it wider. */
export function HeadCell({ column, at }: { column: Column; at: number }) {
  const { databaseId, view, world, columns, readOnly } = useViewHere();
  const cell = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<"menu" | "left" | "right" | null>(null);
  const close = () => {
    const grid = cell.current?.closest<HTMLElement>("[role=grid]");
    setOpen(null);
    // Back to the table for the keys, unless someone went on to something else.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        grid?.focus({ preventScroll: true });
    });
  };
  const sort = view.sorts.find((s) => s.column === column.id);
  const isTitle = column.type === "title";
  const look = (
    <>
      <FaIcon
        name={TYPES[column.type].icon}
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: "var(--b-pitch-500)" }}
      />
      <span className="truncate">{column.name}</span>
      {sort && (
        <FaIcon
          name={sort.down ? "arrowDown" : "arrowUp"}
          className="h-2.5 w-2.5 shrink-0"
        />
      )}
    </>
  );
  return (
    <div
      ref={cell}
      {...isHead(at + 1, sort)}
      data-item={isTitle ? undefined : column.id}
      title={column.hint}
      className={cn("b-db-head", isTitle && "is-title")}
      style={cellWidth(column.id)}
    >
      {readOnly ? (
        <span className="b-db-head-name">{look}</span>
      ) : (
        <button
          type="button"
          className="b-db-head-name"
          aria-haspopup="dialog"
          aria-expanded={open === "menu"}
          onClick={() => {
            // One that is half off the screen would take its menu with it.
            cell.current?.scrollIntoView({
              block: "nearest",
              inline: "nearest",
            });
            setOpen("menu");
          }}
          onPointerDown={(e) => {
            const list = cell.current?.parentElement;
            if (isTitle || !list || !cell.current) return;
            dragInList(e, {
              list,
              look: cell.current,
              axis: "x",
              onMove: (before) =>
                before !== column.id &&
                void databaseActions.change(databaseId, {
                  do: "column.move",
                  id: column.id,
                  before,
                  view: view.id,
                }),
            });
          }}
        >
          {look}
        </button>
      )}
      {!readOnly && <Edge column={column} />}
      {open && (
        <Anchored
          at={cell.current}
          label={open === "menu" ? column.name : "New column"}
          onClose={close}
        >
          {open === "menu" ? (
            <ColumnMenu
              databaseId={databaseId}
              column={column}
              view={view}
              world={world}
              onClose={close}
              // The menu closes first, and this opens in its place.
              onInsert={(side) => setTimeout(() => setOpen(side), 0)}
            />
          ) : (
            <NewColumn
              databaseId={databaseId}
              world={world}
              view={view}
              before={
                open === "left" ? column.id : (columns[at + 1]?.id ?? null)
              }
              onClose={close}
            />
          )}
        </Anchored>
      )}
    </div>
  );
}

/** Pulls a column wider. Two clicks make it as wide as what is in it. */
function Edge({ column }: { column: Column }) {
  const { databaseId, view } = useViewHere();
  const save = (width: number) =>
    void databaseActions.change(databaseId, {
      do: "view.column",
      id: view.id,
      column: column.id,
      set: { width },
    });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the width is a matter of taste, and nothing is out of reach without it
    <div
      className="b-db-edge"
      onDoubleClick={(e) => {
        const table = e.currentTarget.closest<HTMLElement>("[role=grid]");
        if (table) save(widestIn(table, column.id));
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        const table = e.currentTarget.closest<HTMLElement>("[role=grid]");
        if (!table) return;
        const before = widthOf(view, column);
        const widthAt = (x: number) =>
          Math.max(NARROWEST, Math.round(before + x));
        const show = (width: number) =>
          table.style.setProperty(
            widthVar(column.id),
            shownWidth(column, width),
          );
        pull(e, {
          onMove: (x) => show(widthAt(x)),
          onEnd: (x, _y, isDone) => {
            if (!isDone) show(before);
            else if (widthAt(x) !== before) save(widthAt(x));
          },
        });
      }}
    />
  );
}

const ROOM = 28;
const WIDEST = 480;
function widestIn(table: HTMLElement, column: string) {
  const widths = [
    ...table.querySelectorAll<HTMLElement>(`[data-cell="${column}"]`),
  ].map((cell) =>
    [...cell.children].reduce((sum, c) => sum + c.scrollWidth + 6, 0),
  );
  return Math.min(WIDEST, Math.max(NARROWEST, ...widths.map((w) => w + ROOM)));
}
