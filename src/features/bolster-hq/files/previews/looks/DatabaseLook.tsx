import { type ReactNode, useMemo } from "react";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { CellView, RowTitle } from "../../database/cells/CellView";
import { shownColumns, TITLE } from "../../database/model";
import { today, weekStart } from "../../database/store/clock";
import { useDatabase, useWorld } from "../../database/store/useDatabase";
import { rowsOf } from "../../database/store/viewRows";
import type { HqFile } from "../../types";
import { MOST_COLUMNS, MOST_ROWS, SmallTable } from "./SmallTable";
import "../../database/ui/values.css";

/**
 * The first rows of a database, in the order and with the filter of its first view.
 *
 * Made of what this browser knows already, so nothing is asked for. As in the database
 * itself, someone sees only the rows that are for them.
 *
 * @param empty shows when there are no rows
 */
export function DatabaseLook({
  file,
  empty,
}: {
  file: HqFile;
  empty?: ReactNode;
}) {
  const database = useDatabase(file.id);
  const world = useWorld(file.id);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const look = useMemo(() => {
    if (!database || !world) return null;
    const { props, rows: all } = database;
    const [view] = props.views;
    const about = { me, today: today(), weekStart: weekStart() };
    // A board shows only names until someone asks for more, and is no table here.
    const columns = shownColumns(props.columns, { ...view, type: "table" });
    const rows = rowsOf(file.id, all, view, world, about).rows.slice(
      0,
      MOST_ROWS,
    );
    return {
      // There is room for three, so none that is still empty.
      columns: columns
        .filter((c) => c.id === TITLE || rows.some((r) => world.text(r, c)))
        .slice(0, MOST_COLUMNS),
      rows,
    };
  }, [database, world, me, file.id]);
  if (!world || !look?.rows.length) return empty;
  return (
    <SmallTable
      head={look.columns.map((c) => c.name)}
      rows={look.rows.map((row) => ({
        key: row.id,
        cells: look.columns.map((column) =>
          column.id === TITLE ? (
            <RowTitle key={column.id} row={row} />
          ) : (
            <CellView key={column.id} row={row} column={column} world={world} />
          ),
        ),
      }))}
    />
  );
}
