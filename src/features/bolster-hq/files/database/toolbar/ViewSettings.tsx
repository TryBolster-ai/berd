import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import {
  canGroupBy,
  type Column,
  type GroupBy,
  isShown,
  type OpensIn,
  type View,
  VIEW_TYPES,
} from "../model";
import { databaseActions } from "../store/actions";
import { Choice, Setting } from "../ui/Choice";
import { TYPES, VIEWS } from "../ui/icons";
import { Switch } from "../ui/Switch";
import { useViewHere } from "../ViewContext";
import { ShownColumns } from "./ShownColumns";
import { viewName } from "./ViewTabs";

const OPENS: { id: OpensIn; name: string }[] = [
  { id: "side", name: "Beside the view" },
  { id: "center", name: "In the middle" },
  { id: "page", name: "As a full page" },
];
const TIMES: { id: GroupBy; name: string }[] = [
  { id: "day", name: "Day" },
  { id: "week", name: "Week" },
  { id: "month", name: "Month" },
  { id: "year", name: "Year" },
];

/** How a view looks, for everyone: its kind, its columns and its groups. */
export function ViewSettings() {
  const { databaseId, view, database } = useViewHere();
  const { columns } = database.props;
  const [screen, setScreen] = useState<"main" | "columns">("main");
  const set = (change: Partial<View>) =>
    void databaseActions.change(databaseId, {
      do: "view.change",
      id: view.id,
      set: change,
    });

  if (screen === "columns")
    return <ShownColumns onBack={() => setScreen("main")} />;
  const shown = columns.filter((c) => isShown(view, c)).length;
  const groupable = columns.filter(canGroupBy);
  const isCards = view.type === "board" || view.type === "gallery";
  return (
    <div className="w-72 max-w-[calc(100vw-24px)] p-1">
      <p className="px-2 pt-1 pb-1.5 font-medium">{viewName(view)}</p>
      <div className="grid grid-cols-3 gap-1 px-1 pb-1.5">
        {VIEW_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={view.type === type}
            className={cn("b-db-kind", view.type === type && "is-chosen")}
            onClick={() => set({ type })}
          >
            <FaIcon name={VIEWS[type].icon} className="h-4 w-4" />
            {VIEWS[type].name}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="b-db-line w-full"
        onClick={() => setScreen("columns")}
      >
        <FaIcon name="eye" className="h-3.5 w-3.5" />
        <span className="flex-1 text-left">Columns</span>
        <span className="b-db-quiet">{shown} shown</span>
        <FaIcon name="chevronRight" className="h-2.5 w-2.5" />
      </button>
      {view.type !== "calendar" && view.type !== "gallery" && (
        <GroupSettings columns={groupable} view={view} set={set} />
      )}
      {(view.type === "calendar" || view.type === "timeline") && (
        <Setting name="By date">
          <Choice
            label="By date"
            placeholder="Add a date column first"
            items={columns
              .filter((c) =>
                ["date", "createdAt", "changedAt"].includes(c.type),
              )
              .map((c) => ({
                id: c.id,
                name: c.name,
                icon: TYPES[c.type].icon,
              }))}
            value={view.date}
            onChange={(date) => set({ date })}
          />
        </Setting>
      )}
      {isCards && (
        <>
          <Setting name="Card size">
            <Choice
              label="Card size"
              items={[
                { id: "small", name: "Small" },
                { id: "medium", name: "Medium" },
                { id: "large", name: "Large" },
              ]}
              value={view.size}
              onChange={(size) => set({ size })}
            />
          </Setting>
          <Setting name="On top">
            <Choice
              label="On top of a card"
              items={[
                { id: "none", name: "Nothing" },
                { id: "page", name: "Start of the page" },
                { id: "cover", name: "Cover of the page" },
                ...columns
                  .filter((c) => c.type === "files")
                  .map((c) => ({ id: c.id, name: c.name })),
              ]}
              value={view.cover ?? "none"}
              onChange={(id) => set({ cover: id === "none" ? null : id })}
            />
          </Setting>
        </>
      )}
      {view.type === "table" && (
        <Switch
          label="Show all of long texts"
          on={view.wrap}
          onChange={(wrap) => set({ wrap })}
        />
      )}
      <Setting name="Rows open">
        <Choice
          label="Rows open"
          items={OPENS}
          value={view.open}
          onChange={(open) => set({ open })}
        />
      </Setting>
    </div>
  );
}

function GroupSettings({
  columns,
  view,
  set,
}: {
  columns: Column[];
  view: View;
  set: (change: Partial<View>) => void;
}) {
  const { group } = view;
  const by = columns.find((c) => c.id === group?.column);
  const isDate = by && ["date", "createdAt", "changedAt"].includes(by.type);
  return (
    <>
      <Setting name="Group by">
        <Choice
          label="Group by"
          items={[
            // A board is made of groups.
            ...(view.type === "board" ? [] : [{ id: "", name: "Nothing" }]),
            ...columns.map((c) => ({
              id: c.id,
              name: c.name,
              icon: TYPES[c.type].icon,
            })),
          ]}
          value={group?.column ?? ""}
          onChange={(column) =>
            set({ group: column ? { column, hidden: [] } : null })
          }
        />
      </Setting>
      {group && isDate && (
        <Setting name="For each">
          <Choice
            label="For each"
            items={TIMES}
            value={group.by ?? "day"}
            onChange={(time) => set({ group: { ...group, by: time } })}
          />
        </Setting>
      )}
      {group && by?.type === "status" && (
        <Switch
          label="Group by to do, doing, done"
          on={group.by === "group"}
          onChange={(on) =>
            set({ group: { ...group, by: on ? "group" : undefined } })
          }
        />
      )}
      {group && (
        <Switch
          label="Hide empty groups"
          on={Boolean(group.hideEmpty)}
          onChange={(hideEmpty) => set({ group: { ...group, hideEmpty } })}
        />
      )}
    </>
  );
}
