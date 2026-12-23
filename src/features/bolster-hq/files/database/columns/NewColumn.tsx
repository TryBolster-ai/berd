import { useState } from "react";
import type { HqFile } from "../../types";
import {
  type Change,
  type ColumnType,
  newId,
  type View,
  type World,
} from "../model";
import { databaseActions } from "../store/actions";
import { useDatabase } from "../store/useDatabase";
import { TYPES } from "../ui/icons";
import { ColumnMenu } from "./ColumnMenu";
import { RelationForm } from "./RelationForm";
import { NewTypePicker } from "./TypePicker";

/** On cards and in lists a column only shows when someone asks for it, and whoever adds
    one there does. */
const shownIn = (view: View | undefined, column: string): Change[] =>
  view && view.type !== "table"
    ? [{ do: "view.column", id: view.id, column, set: { hidden: false } }]
    : [];

/** Adds a column: what goes in it, and then whatever that needs, such as the options
    of a select or the formula. */
export function NewColumn({
  databaseId,
  world,
  view,
  before = null,
  onClose,
}: {
  databaseId: string;
  world: World<HqFile>;
  view?: View;
  /** The column it goes in front of. At the end without. */
  before?: string | null;
  onClose: () => void;
}) {
  const [type, setType] = useState<ColumnType | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const database = useDatabase(databaseId);
  const column = database?.props.columns.find((c) => c.id === made);

  const add = (change: Extract<Change, { do: "column.add" }>) => {
    const id = change.column.id ?? newId();
    void databaseActions.change(databaseId, change, ...shownIn(view, id));
    setMade(id);
  };

  if (column)
    return (
      <ColumnMenu
        databaseId={databaseId}
        column={column}
        world={world}
        start={
          ["formula", "rollup", "select", "multi"].includes(column.type)
            ? "settings"
            : "main"
        }
        onClose={onClose}
      />
    );
  if (type === "relation")
    return (
      <div className="w-72">
        <RelationForm
          databaseId={databaseId}
          before={before}
          view={view?.id}
          onAdd={add}
        />
      </div>
    );
  return (
    <div className="w-80 max-w-[calc(100vw-16px)]">
      <NewTypePicker
        onPick={(next) => {
          setType(next);
          if (next === "relation") return;
          add({
            do: "column.add",
            column: { id: newId(), name: TYPES[next].name, type: next },
            before,
            view: view?.id,
          });
        }}
      />
    </div>
  );
}
