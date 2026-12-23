import { memo } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../../components/FaIcon";
import type { HqFile } from "../../../types";
import { CellView, RowTitle } from "../../cells/CellView";
import { Tick } from "../../cells/looks";
import type { Column, World } from "../../model";
import { isCell, isCheck, isRow } from "./roles";
import type { RowLine } from "./lines";
import { cellWidth } from "./widths";

/** Which cells of a row are selected, as numbers of columns. */
export interface RowSelection {
  from: number;
  to: number;
  /** The one that is typed in. */
  active: number | null;
  isFirst: boolean;
  isLast: boolean;
}

interface Props {
  line: RowLine;
  /** Counted from one below the names of the columns. */
  at: number;
  columns: Column[];
  /** Those that hold numbers, which line up at the right. */
  numbers: Set<string>;
  world: World<HqFile>;
  wrap: boolean;
  readOnly: boolean;
  selection: RowSelection | null;
  isPicked: boolean;
  /** Part of what would be filled now. */
  isFilling: boolean;
  /** Its page is open beside the table. */
  isOpen: boolean;
  gridId: string;
}

export const cellId = (gridId: string, line: string, column: string) =>
  `${gridId}-${line}-${column}`.replace(/[^\w-]/g, "_");

/** One row. It has no handlers of its own: the table looks at what was pressed, so that
    a row is cheap to draw. */
export const TableRow = memo(function TableRow({
  line,
  at,
  columns,
  numbers,
  world,
  wrap,
  readOnly,
  selection,
  isPicked,
  isFilling,
  isOpen,
  gridId,
}: Props) {
  const { row } = line;
  return (
    <div
      {...isRow(at + 1, isPicked)}
      data-line={line.key}
      data-row={row.id}
      data-in={line.group}
      className={cn(
        "b-db-row",
        wrap && "is-wrapped",
        isPicked && "is-picked",
        isOpen && "is-open",
      )}
    >
      <div className="b-db-gutter" {...isCell()}>
        {!readOnly && (
          <>
            <button
              type="button"
              tabIndex={-1}
              data-press="grip"
              aria-label="Row menu, or drag to move"
              className="b-db-grip"
            >
              <FaIcon name="gripVertical" className="h-3 w-3" />
            </button>
            <button
              type="button"
              {...isCheck(isPicked)}
              aria-label={`Select ${row.title || "Untitled"}`}
              tabIndex={-1}
              data-press="pick"
              className="b-db-pick"
            >
              <Tick on={isPicked} />
            </button>
          </>
        )}
      </div>
      {columns.map((column, i) => {
        const isIn = Boolean(
          selection && i >= selection.from && i <= selection.to,
        );
        const isActive = selection?.active === i;
        return (
          <div
            key={column.id}
            {...isCell(i + 1, isIn)}
            id={cellId(gridId, line.key, column.id)}
            data-cell={column.id}
            className={cn(
              "b-db-cell",
              column.type === "title" && "is-title",
              numbers.has(column.id) && "is-number",
              isIn && "is-in",
              isActive && "is-active",
              isIn && selection?.isFirst && "is-top",
              isIn && selection?.isLast && "is-bottom",
              isIn && i === selection?.from && "is-left",
              isIn && i === selection?.to && "is-right",
              isFilling && isIn && "is-filling",
            )}
            style={cellWidth(column.id)}
          >
            {column.type === "title" ? (
              <>
                <RowTitle row={row} wrap={wrap} />
                <button
                  type="button"
                  tabIndex={-1}
                  data-press="open"
                  className="b-db-open"
                >
                  <FaIcon name="panelRight" className="h-3 w-3" />
                  Open
                </button>
              </>
            ) : (
              <CellView row={row} column={column} world={world} wrap={wrap} />
            )}
            {isIn && !readOnly && selection?.isLast && i === selection.to && (
              <span
                aria-hidden="true"
                data-press="fill"
                className="b-db-fill"
              />
            )}
          </div>
        );
      })}
    </div>
  );
});
