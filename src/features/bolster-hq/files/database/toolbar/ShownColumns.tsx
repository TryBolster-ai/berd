import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import { ColumnMenu } from "../columns/ColumnMenu";
import { NewColumn } from "../columns/NewColumn";
import { type Change, isShown, orderedColumns } from "../model";
import { databaseActions } from "../store/actions";
import { TYPES } from "../ui/icons";
import { SortableList } from "../ui/SortableList";
import { useViewHere } from "../ViewContext";

/** Which columns show in this view, and in which order. */
export function ShownColumns({ onBack }: { onBack: () => void }) {
  const { databaseId, view, world, database } = useViewHere();
  const [editing, setEditing] = useState<string | null>(null);
  const [isAdding, setAdding] = useState(false);
  const columns = orderedColumns(database.props.columns, view);
  const change = (...changes: Change[]) =>
    void databaseActions.change(databaseId, ...changes);
  const look = (column: string, hidden: boolean): Change => ({
    do: "view.column",
    id: view.id,
    column,
    set: { hidden },
  });
  const column = columns.find((c) => c.id === editing);

  if (column)
    return (
      <ColumnMenu
        databaseId={databaseId}
        column={column}
        view={view}
        world={world}
        onClose={() => setEditing(null)}
      />
    );
  if (isAdding)
    return (
      <NewColumn
        databaseId={databaseId}
        world={world}
        view={view}
        onClose={() => setAdding(false)}
      />
    );
  const others = columns.filter((c) => c.type !== "title");
  const allShown = others.every((c) => isShown(view, c));
  return (
    <div className="w-72 max-w-[calc(100vw-24px)] p-1">
      <div className="flex items-center">
        <button type="button" className="b-db-line" onClick={onBack}>
          <FaIcon name="arrowLeft" className="h-3 w-3" />
          Back
        </button>
        <button
          type="button"
          className="b-db-line ml-auto"
          onClick={() => change(...others.map((c) => look(c.id, allShown)))}
        >
          {allShown ? "Hide all" : "Show all"}
        </button>
      </div>
      <SortableList
        items={columns}
        nameOf={(c) => c.name}
        fixed={(c) => c.type === "title"}
        onMove={(id, before) =>
          change({ do: "column.move", id, before, view: view.id })
        }
      >
        {(c) => (
          <div className="flex items-center">
            <button
              type="button"
              className="b-db-line min-w-0 flex-1"
              onClick={() => setEditing(c.id)}
            >
              <FaIcon name={TYPES[c.type].icon} className="h-3.5 w-3.5" />
              <span className="truncate">{c.name}</span>
            </button>
            {c.type !== "title" && (
              <button
                type="button"
                role="switch"
                aria-checked={isShown(view, c)}
                aria-label={`Show ${c.name}`}
                className="p-2"
                onClick={() => change(look(c.id, isShown(view, c)))}
              >
                <span
                  aria-hidden="true"
                  className={cn("b-db-switch", isShown(view, c) && "is-on")}
                >
                  <span />
                </span>
              </button>
            )}
          </div>
        )}
      </SortableList>
      <button
        type="button"
        className="b-db-line w-full"
        onClick={() => setAdding(true)}
      >
        <FaIcon name="plus" className="h-3.5 w-3.5" />
        New column
      </button>
    </div>
  );
}
