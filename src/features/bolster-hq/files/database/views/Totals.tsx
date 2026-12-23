import { FaIcon } from "../../../components/FaIcon";
import type { HqFile } from "../../types";
import { DropMenu } from "../../ui/Menu";
import { TOTAL_NAMES, SHORT_TOTALS } from "../columns/words";
import { type Column, totalOf, totalsFor, totalText } from "../model";
import { databaseActions } from "../store/actions";
import { useViewHere } from "../ViewContext";

/** What a column adds up to, for all rows of a view or of a group. */
export function TotalCell({
  column,
  rows,
}: {
  column: Column;
  rows: HqFile[];
}) {
  const { databaseId, view, world, readOnly } = useViewHere();
  const totals = totalsFor(world.kindOf(databaseId, column));
  const chosen = view.columns[column.id]?.total;
  // A sum means nothing any more when a formula gives words now.
  const total = totals.find((t) => t === chosen) ?? null;
  const look = total && (
    <>
      <span className="b-db-quiet truncate text-xs">{SHORT_TOTALS[total]}</span>
      <span className="truncate font-medium">
        {totalText(
          totalOf(
            rows.map((r) => world.seen(r, column)),
            total,
          ),
          total,
          world.formatOf(databaseId, column),
          world.names,
        )}
      </span>
    </>
  );
  if (readOnly) return <span className="b-db-total">{look}</span>;
  const set = (next: string | null) =>
    void databaseActions.change(databaseId, {
      do: "view.column",
      id: view.id,
      column: column.id,
      set: { total: next },
    });
  return (
    <DropMenu
      align="end"
      entries={[
        {
          label: "Nothing",
          checked: !total,
          onSelect: () => set(null),
        },
        ...totals.map((t) => ({
          label: TOTAL_NAMES[t],
          checked: t === total,
          onSelect: () => set(t),
        })),
      ]}
    >
      <button
        type="button"
        tabIndex={-1}
        className="b-db-total"
        aria-label={`Total of ${column.name}`}
      >
        {look ?? (
          <span className="b-db-quiet b-db-total-hint text-xs">
            Total
            <FaIcon name="chevronDown" className="h-2 w-2" />
          </span>
        )}
      </button>
    </DropMenu>
  );
}
