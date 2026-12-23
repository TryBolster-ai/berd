import { useId, useMemo, useRef, useState } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { RightClickMenu } from "../../../ui/Menu";
import { mineActions, viewKey } from "../../store/mine";
import { useViewHere } from "../../ViewContext";
import { NothingHere } from "../NothingHere";
import { rowEntries } from "../rowEntries";
import { addAndName } from "./commands";
import { GridEditor } from "./GridEditor";
import { GroupLine } from "./GroupLine";
import type { Grid } from "./grid";
import { onGridKey } from "./keys";
import type { Line } from "./lines";
import { PickedBar } from "./PickedBar";
import { chooseUnder, click, press } from "./press";
import type { Range } from "./range";
import { TableHead } from "./TableHead";
import { cellId, type RowSelection, TableRow } from "./TableRow";
import { TotalsLine } from "./TotalsLine";
import { useGrid } from "./useGrid";
import { useLines } from "./useLines";
import { allWidths } from "./widths";
import "./table.css";
// After it, because on a narrow screen they change where the names stay.
import "./rows.css";
import "./lines.css";

/** Rows and columns, which work like a spreadsheet. */
export function TableView() {
  const here = useViewHere();
  const { columns, view, databaseId, rows } = here;
  const gridId = useId();
  const table = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [filling, setFilling] = useState<number | null>(null);
  const lines = useLines(body);
  const { grid, now } = useGrid(here, lines.rowLines, table, reveal);
  const { state } = grid;
  const numbers = useMemo(
    () =>
      new Set(
        columns
          .filter((c) => c.type !== "counter" && c.show !== "bar")
          .filter((c) => here.world.kindOf(databaseId, c) === "number")
          .map((c) => c.id),
      ),
    [columns, here.world, databaseId],
  );
  const key = viewKey(databaseId, view.id);

  function reveal({ to }: Range) {
    if (!here.inPage)
      lines.scrollTo(lines.lines.findIndex((l) => l.key === to.line));
    // It may only be drawn after scrolling there.
    requestAnimationFrame(() =>
      document
        .getElementById(cellId(gridId, to.line, to.column))
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }

  const pickAll = () =>
    grid.set({
      range: null,
      picked:
        state.picked.size >= rows.length
          ? new Set()
          : new Set(rows.map((r) => r.id)),
    });

  const active = state.range?.from;
  return (
    <div className={here.inPage ? "b-db-table is-in-page" : "b-db-table"}>
      <RightClickMenu
        entries={rowEntries(here, grid.chosenRows(), groupOf(grid))}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: only the rows on screen are drawn, which a table element cannot say */}
        <div
          ref={table}
          role="grid"
          tabIndex={0}
          aria-label={here.database.file.title || "Untitled"}
          aria-rowcount={rows.length + 1}
          aria-colcount={columns.length}
          aria-multiselectable="true"
          aria-readonly={here.readOnly}
          aria-activedescendant={
            active && cellId(gridId, active.line, active.column)
          }
          className="b-db-grid"
          style={allWidths(view, columns)}
          onKeyDown={(e) => onGridKey(e, now())}
          onPointerDown={(e) => press(e, now, setFilling)}
          onClick={(e) => click(e, now)}
          onContextMenuCapture={(e) => chooseUnder(e, now())}
        >
          <TableHead
            allPicked={rows.length > 0 && state.picked.size >= rows.length}
            onPickAll={pickAll}
          />
          <div ref={body} role="presentation">
            <div aria-hidden="true" style={{ height: lines.before }} />
            {lines.shown.map(({ line, index }) => (
              <div
                key={line.key}
                role="presentation"
                data-index={index}
                ref={lines.measure}
              >
                {draw(line)}
              </div>
            ))}
            <div aria-hidden="true" style={{ height: lines.after }} />
          </div>
          {rows.length === 0 && <NothingHere />}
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
          {!here.groups && rows.length > 0 && <TotalsLine rows={rows} foot />}
        </div>
      </RightClickMenu>
      <GridEditor grid={grid} gridId={gridId} />
      <PickedBar grid={grid} />
    </div>
  );

  function draw(line: Line) {
    switch (line.kind) {
      case "group":
        return (
          <GroupLine
            name={line.group.key}
            count={line.group.rows.length}
            isClosed={line.isClosed}
            onToggle={() => mineActions.toggleGroup(key, line.group.key)}
            onAdd={() => {
              if (line.isClosed) mineActions.toggleGroup(key, line.group.key);
              addAndName(now(), { group: line.group.key });
            }}
          />
        );
      case "add":
        return (
          <button
            type="button"
            tabIndex={-1}
            className="b-db-new"
            onClick={() => addAndName(now(), { group: line.group })}
          >
            <FaIcon name="plus" className="h-3 w-3" />
            New
          </button>
        );
      case "totals":
        return <TotalsLine rows={line.rows} />;
      default: {
        const at = grid.sheet.lines.indexOf(line.key);
        return (
          <TableRow
            line={line}
            at={at + 1}
            columns={columns}
            numbers={numbers}
            world={here.world}
            wrap={view.wrap}
            readOnly={here.readOnly}
            isPicked={state.picked.has(line.row.id)}
            isOpen={here.openId === line.row.id}
            gridId={gridId}
            {...selectionOf(grid, at, filling)}
          />
        );
      }
    }
  }
}

/** What of a row is selected. The same object when nothing is, so that only rows whose
    selection changes are drawn again. */
function selectionOf(
  { box, state, sheet }: Grid,
  at: number,
  filling: number | null,
): { selection: RowSelection | null; isFilling: boolean } {
  if (!box) return { selection: null, isFilling: false };
  const isFilling = filling !== null && at > box.bottom && at <= filling;
  if (!isFilling && (at < box.top || at > box.bottom))
    return { selection: null, isFilling: false };
  const { from } = state.range ?? {};
  return {
    isFilling,
    selection: {
      from: box.left,
      to: box.right,
      active:
        from && sheet.lines[at] === from.line
          ? sheet.columns.indexOf(from.column)
          : null,
      isFirst: at === box.top,
      isLast: at === (filling ?? box.bottom),
    },
  };
}

const groupOf = (grid: Grid) => ({
  group: grid.lines.find((l) => l.key === grid.state.range?.from.line)?.group,
});
