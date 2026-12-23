import { useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import { DropMenu, Popup } from "../../ui/Menu";
import { databaseEntries } from "../io/entries";
import { newId } from "../model";
import { mineActions, viewKey } from "../store/mine";
import { TYPES } from "../ui/icons";
import { ListPicker } from "../ui/ListPicker";
import { useViewHere } from "../ViewContext";
import { ActiveFilters } from "./ActiveFilters";
import { NewButton } from "./NewButton";
import { newRule } from "./rules";
import { SearchField } from "./SearchField";
import { ViewSettings } from "./ViewSettings";
import { ViewTabs } from "./ViewTabs";

/** Above a view: the other views, what it is filtered and sorted by, and a button for
    a new row. */
export function Toolbar({
  views,
  place,
  differs,
  search,
  onOpen,
  onSearch,
  onImport,
}: {
  views: Parameters<typeof ViewTabs>[0]["views"];
  place: string | null;
  differs: boolean;
  search: string;
  onOpen: (viewId: string) => void;
  onSearch: (text: string) => void;
  onImport: () => void;
}) {
  const here = useViewHere();
  const { databaseId, view, readOnly } = here;
  const [settings, setSettings] = useState(false);
  return (
    <>
      <div className="b-db-toolbar">
        <ViewTabs
          databaseId={databaseId}
          views={views}
          open={view}
          place={place}
          readOnly={readOnly}
          onOpen={onOpen}
          onSettings={() => setSettings(true)}
        />
        <div className="b-db-tools">
          <AddFilter />
          <AddSort />
          <SearchField text={search} onChange={onSearch} />
          {!readOnly && (
            <Popup
              align="end"
              open={settings}
              onOpenChange={setSettings}
              trigger={
                <button
                  type="button"
                  className="b-tool"
                  aria-label="View settings"
                  title="View settings"
                >
                  <FaIcon name="sliders" className="h-3.5 w-3.5" />
                </button>
              }
            >
              <ViewSettings />
            </Popup>
          )}
          <DropMenu entries={databaseEntries(here, onImport)}>
            <button
              type="button"
              className="b-tool"
              aria-label="More"
              title="More"
            >
              <FaIcon name="ellipsis" className="h-3.5 w-3.5" />
            </button>
          </DropMenu>
          {!readOnly && <NewButton />}
        </div>
      </div>
      <ActiveFilters differs={differs} />
    </>
  );
}

/** Picks the column first. What it has to be is asked in the filter itself. */
function AddFilter() {
  const { databaseId, database, view, world } = useViewHere();
  const { filter } = view;
  return (
    <PickColumn
      label="Filter"
      icon="filter"
      isOn={filter !== null}
      onPick={(column) =>
        mineActions.draft(viewKey(databaseId, view.id), {
          filter: {
            id: filter?.id ?? newId(),
            all: filter?.all ?? true,
            of: [
              ...(filter?.of ?? []),
              newRule(column, world.kindOf(databaseId, column)),
            ],
          },
        })
      }
      columns={database.props.columns}
    />
  );
}

function AddSort() {
  const { databaseId, database, view } = useViewHere();
  return (
    <PickColumn
      label="Sort"
      icon="sort"
      isOn={view.sorts.length > 0}
      onPick={({ id }) =>
        mineActions.draft(viewKey(databaseId, view.id), {
          sorts: [...view.sorts, { column: id, down: false }],
        })
      }
      columns={database.props.columns.filter(
        (c) => !view.sorts.some((s) => s.column === c.id),
      )}
    />
  );
}

function PickColumn({
  label,
  icon,
  isOn,
  columns,
  onPick,
}: {
  label: string;
  icon: "filter" | "sort";
  isOn: boolean;
  columns: ReturnType<typeof useViewHere>["columns"];
  onPick: (column: ReturnType<typeof useViewHere>["columns"][number]) => void;
}) {
  const [open, setOpen] = useState(false);
  const picked = useRef<string | null>(null);
  /* Only once the list is gone and has given the focus back to its button. What opens
     next, such as the filter that was just made, would lose the focus to the button and
     close again. */
  const finish = () => {
    const column = columns.find((c) => c.id === picked.current);
    picked.current = null;
    if (column) onPick(column);
  };
  return (
    <Popup
      align="end"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          className={cn("b-tool", isOn && "b-db-on")}
          aria-label={label}
          title={label}
          onFocus={finish}
        >
          <FaIcon name={icon} className="h-3.5 w-3.5" />
        </button>
      }
    >
      <div className="w-56">
        <ListPicker
          label={`${label} by`}
          placeholder={`${label} by`}
          items={columns.map((c) => ({
            id: c.id,
            text: c.name,
            look: (
              <>
                <FaIcon name={TYPES[c.type].icon} className="h-3.5 w-3.5" />
                <span className="truncate">{c.name}</span>
              </>
            ),
          }))}
          onPick={(id) => {
            picked.current = id;
            setOpen(false);
          }}
        />
      </div>
    </Popup>
  );
}
