import type { HqFile } from "../../types";
import {
  type Column,
  DATE_FORMATS,
  type DateFormat,
  hasOptions,
  NUMBER_FORMATS,
  rollupsFor,
  type World,
} from "../model";
import { databaseActions } from "../store/actions";
import { NameField } from "../cells/OptionMenu";
import { Choice, Setting } from "../ui/Choice";
import { Switch } from "../ui/Switch";
import { FormulaEditor } from "./FormulaEditor";
import { OptionList } from "./OptionList";
import { dateName, NUMBER_NAMES, TOTAL_NAMES } from "./words";

interface Props {
  databaseId: string;
  column: Column;
  world: World<HqFile>;
}

/** Whether there is anything to set for this type. */
export const hasSettings = (column: Column) =>
  hasOptions(column) ||
  [
    "number",
    "date",
    "createdAt",
    "changedAt",
    "relation",
    "rollup",
    "formula",
    "counter",
  ].includes(column.type);

/** What can be set for one kind of column. */
export function ColumnSettings(props: Props) {
  const { databaseId, column } = props;
  const set = (change: Partial<Column>) =>
    void databaseActions.change(databaseId, {
      do: "column.change",
      id: column.id,
      set: change,
    });
  if (hasOptions(column))
    return <OptionList databaseId={databaseId} column={column} />;
  switch (column.type) {
    case "number":
      return <NumberSettings column={column} set={set} />;
    case "date":
    case "createdAt":
    case "changedAt":
      return (
        <Setting name="Format">
          <Choice
            label="Format"
            items={DATE_FORMATS.map((id) => ({ id, name: dateName(id) }))}
            value={column.dateFormat}
            onChange={(dateFormat: DateFormat) => set({ dateFormat })}
          />
        </Setting>
      );
    case "relation":
      return (
        <Switch
          label="Only one row"
          on={Boolean(column.one)}
          onChange={(one) => set({ one })}
        />
      );
    case "rollup":
      return <RollupSettings {...props} set={set} />;
    case "formula":
      return (
        <>
          <FormulaEditor {...props} />
          {props.world.kindOf(databaseId, column) === "number" && (
            <NumberFormat column={column} set={set} />
          )}
        </>
      );
    case "counter":
      return (
        <Setting name="In front">
          <NameField
            label="In front of the number"
            name={column.prefix ?? ""}
            onSave={(prefix) => set({ prefix })}
            onEnter={() => {}}
          />
        </Setting>
      );
    default:
      return null;
  }
}

type Set = (change: Partial<Column>) => void;

function NumberFormat({ column, set }: { column: Column; set: Set }) {
  return (
    <>
      <Setting name="Format">
        <Choice
          label="Format"
          items={NUMBER_FORMATS.map((id) => ({ id, name: NUMBER_NAMES[id] }))}
          value={column.format}
          onChange={(format) => set({ format })}
        />
      </Setting>
      <Setting name="Decimals">
        <Choice
          label="Decimals"
          items={["auto", "0", "1", "2", "3", "4"].map((id) => ({
            id,
            name: id === "auto" ? "As typed" : id,
          }))}
          value={column.decimals === null ? "auto" : String(column.decimals)}
          onChange={(id) =>
            set({ decimals: id === "auto" ? null : Number(id) })
          }
        />
      </Setting>
    </>
  );
}

function NumberSettings({ column, set }: { column: Column; set: Set }) {
  return (
    <>
      <NumberFormat column={column} set={set} />
      <Switch
        label="Show as a bar"
        on={column.show === "bar"}
        onChange={(on) => set({ show: on ? "bar" : "number" })}
      />
      {column.show === "bar" && column.format !== "percent" && (
        <Setting name="Full at">
          <NameField
            label="Full at"
            name={String(column.of ?? 100)}
            onSave={(of) => Number(of) > 0 && set({ of: Number(of) })}
            onEnter={() => {}}
          />
        </Setting>
      )}
    </>
  );
}

/** Which linked rows, which of their columns, and what to say about it. */
function RollupSettings({
  databaseId,
  column,
  world,
  set,
}: Props & { set: Set }) {
  const { columns = [] } = world.databases.get(databaseId) ?? {};
  const relations = columns.filter((c) => c.type === "relation");
  const relation = relations.find((c) => c.id === column.relation);
  const target = world.databases.get(relation?.databaseId ?? "");
  const about = target?.columns.find((c) => c.id === column.column);
  if (relations.length === 0)
    return (
      <p className="b-db-quiet px-2 py-1.5">
        Add a relation first. A rollup adds up what the linked rows say.
      </p>
    );
  return (
    <>
      <Setting name="Relation">
        <Choice
          label="Relation"
          items={relations.map((c) => ({ id: c.id, name: c.name }))}
          value={column.relation}
          onChange={(id) => set({ relation: id, column: null, show: "all" })}
        />
      </Setting>
      {target && (
        <Setting name="Column">
          <Choice
            label="Column"
            items={target.columns
              // One that needs this one would go round in a circle.
              .filter((c) => c.id !== column.id)
              .map((c) => ({ id: c.id, name: c.name }))}
            value={column.column}
            onChange={(id) => set({ column: id, show: "all" })}
          />
        </Setting>
      )}
      {about && relation?.databaseId && (
        <Setting name="Show">
          <Choice
            label="Show"
            items={rollupsFor(world.kindOf(relation.databaseId, about)).map(
              (id) => ({ id, name: TOTAL_NAMES[id] }),
            )}
            value={column.show}
            onChange={(show) => set({ show })}
          />
        </Setting>
      )}
    </>
  );
}
