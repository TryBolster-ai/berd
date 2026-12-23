import { cn } from "@/shared/lib/cn";
import type { HqFile } from "../../../types";
import { CellView, RowTitle } from "../../cells/CellView";
import { TITLE } from "../../model";
import { useViewHere } from "../../ViewContext";
import { CardTop } from "./CardTop";

/** A row as a card, on a board and in a gallery. It shows only what is filled in,
    because a card has no names of columns that would say what is missing. */
export function Card({
  row,
  group,
  onPointerDown,
}: {
  row: HqFile;
  group?: string;
  onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
}) {
  const { view, columns, database, world, openRow, openId } = useViewHere();
  const filled = columns.filter((c) => {
    const value = c.id === TITLE ? null : world.value(row, c);
    return value !== null && value !== undefined;
  });
  return (
    // biome-ignore lint/a11y/useSemanticElements: links can be in it, which a button cannot have
    <div
      role="button"
      tabIndex={0}
      data-item={row.id}
      data-row={row.id}
      data-in={group}
      aria-label={row.title || "Untitled"}
      className={cn("b-db-card", openId === row.id && "is-open")}
      onPointerDown={onPointerDown}
      onClick={() => openRow(row.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        openRow(row.id);
      }}
    >
      {view.cover && (
        <CardTop
          row={row}
          show={view.cover}
          column={database.props.columns.find((c) => c.id === view.cover)}
          world={world}
        />
      )}
      <div className="b-db-card-text">
        <div className="flex items-start gap-1.5">
          <RowTitle row={row} wrap />
        </div>
        {filled.map((column) => (
          <div key={column.id} className="b-db-card-value" title={column.name}>
            {column.type === "checkbox" ? (
              <span className="inline-flex items-center gap-1.5">
                <CellView row={row} column={column} world={world} />
                {column.name}
              </span>
            ) : (
              <CellView row={row} column={column} world={world} wrap />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
