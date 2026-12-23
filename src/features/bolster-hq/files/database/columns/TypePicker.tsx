import { useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import type { HqFile } from "../../types";
import {
  type Column,
  COLUMN_TYPES,
  type ColumnType,
  convertColumn,
  type World,
} from "../model";
import { databaseActions } from "../store/actions";
import { today } from "../store/clock";
import { finder } from "../store/find";
import { TYPES } from "../ui/icons";
import { ListPicker } from "../ui/ListPicker";

const items = (types: ColumnType[]) =>
  types.map((type) => ({
    id: type,
    text: TYPES[type].name,
    look: (
      <>
        <FaIcon name={TYPES[type].icon} className="h-3.5 w-3.5 shrink-0" />
        <span className="shrink-0">{TYPES[type].name}</span>
        <span className="b-db-quiet min-w-0 truncate text-xs">
          {TYPES[type].hint}
        </span>
      </>
    ),
  }));

/** The kinds of columns, for a new one. */
export function NewTypePicker({
  onPick,
}: {
  onPick: (type: ColumnType) => void;
}) {
  return (
    <ListPicker
      label="Kind of column"
      placeholder="What goes in it?"
      items={items(COLUMN_TYPES.filter((t) => t !== "title"))}
      onPick={(id) => onPick(id as ColumnType)}
      empty="No kind of column by that name"
    />
  );
}

/** Another type for a column. When something in it has no place in the new type, it
    says how much before anything happens. */
export function TypeChanger({
  databaseId,
  column,
  world,
  onDone,
}: {
  databaseId: string;
  column: Column;
  world: World<HqFile>;
  onDone: () => void;
}) {
  const [asking, setAsking] = useState<{
    type: ColumnType;
    lost: number;
  } | null>(null);
  const rows = world.databases.get(databaseId)?.rows ?? [];
  const convert = (type: ColumnType) => {
    onDone();
    void databaseActions.convert(databaseId, column.id, { type });
  };
  const pick = (type: ColumnType) => {
    if (type === column.type) return onDone();
    const { lost } = convertColumn(
      column,
      { type },
      rows,
      world,
      finder(world, today()),
    );
    if (lost.length === 0) convert(type);
    else setAsking({ type, lost: lost.length });
  };

  if (asking)
    return (
      <div className="space-y-2 p-3">
        <p>
          {asking.lost === 1 ? "One row has" : `${asking.lost} rows have`}{" "}
          something in “{column.name}” that is no{" "}
          {TYPES[asking.type].name.toLowerCase()}. It goes away there.
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className="b-btn b-btn-secondary flex-1"
            onClick={() => setAsking(null)}
          >
            Keep it
          </button>
          <button
            type="button"
            className="b-btn b-btn-primary flex-1"
            onClick={() => convert(asking.type)}
          >
            Change
          </button>
        </div>
      </div>
    );
  return (
    <ListPicker
      label="Kind of column"
      placeholder="Change to"
      // A relation needs a database to go to, which a new column asks for.
      items={items(
        COLUMN_TYPES.filter((t) => t !== "title" && t !== "relation"),
      )}
      chosen={[column.type]}
      onPick={(id) => pick(id as ColumnType)}
      empty="No kind of column by that name"
    />
  );
}
