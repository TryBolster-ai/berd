import { useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { Popup } from "../../ui/Menu";
import { type Filter, isGroup, type Rule, type Sort } from "../model";
import { databaseActions } from "../store/actions";
import { mineActions, viewKey } from "../store/mine";
import { useViewHere } from "../ViewContext";
import { FilterEditor, RuleLine } from "./FilterEditor";
import { changePart, ruleWords } from "./rules";
import { SortEditor } from "./SortEditor";

/** What this person filters and sorts by, on a line under the views. It is only theirs
    until they save it for everyone. */
export function ActiveFilters({ differs }: { differs: boolean }) {
  const { databaseId, database, view, world, readOnly } = useViewHere();
  const { columns } = database.props;
  const key = viewKey(databaseId, view.id);
  const { filter, sorts } = view;
  const setFilter = (next: Filter | null) =>
    mineActions.draft(key, { filter: next });
  const setSorts = (next: Sort[]) => mineActions.draft(key, { sorts: next });
  if (!filter && sorts.length === 0 && !differs) return null;

  const nameOf = (id: string) => columns.find((c) => c.id === id)?.name ?? "";
  // Rules that all have to fit are easy to read side by side. Anything else opens as
  // a whole.
  const isPlain = filter?.all && !filter.of.some(isGroup);
  return (
    <div className="flex flex-wrap items-center gap-1.5 pb-2">
      {sorts.length > 0 && (
        <Chip
          icon={sorts[0].down ? "arrowDown" : "arrowUp"}
          words={
            sorts.length === 1
              ? nameOf(sorts[0].column)
              : `${sorts.length} sorts`
          }
          label="Sorted by"
        >
          <SortEditor sorts={sorts} columns={columns} onChange={setSorts} />
        </Chip>
      )}
      {filter &&
        isPlain &&
        (filter.of as Rule[]).map((rule) => (
          <RuleChip
            key={rule.id}
            rule={rule}
            onChange={(next) =>
              setFilter(changePart(filter, rule.id, () => next))
            }
          />
        ))}
      {filter && !isPlain && (
        <Chip icon="filter" words="Filter" label="Filter">
          <FilterEditor
            databaseId={databaseId}
            columns={columns}
            world={world}
            filter={filter}
            onChange={setFilter}
          />
        </Chip>
      )}
      {filter && isPlain && (
        <Popup
          trigger={
            <button type="button" className="b-db-line py-1! text-xs">
              <FaIcon name="plus" className="h-3 w-3" />
              Filter
            </button>
          }
        >
          <FilterEditor
            databaseId={databaseId}
            columns={columns}
            world={world}
            filter={filter}
            onChange={setFilter}
          />
        </Popup>
      )}
      {differs && (
        <span className="ml-auto flex items-center gap-1">
          <button
            type="button"
            className="b-btn b-btn-ghost min-h-7! px-2!"
            onClick={() => mineActions.dropDraft(key)}
          >
            Reset
          </button>
          {!readOnly && (
            <button
              type="button"
              className="b-btn b-btn-info-soft min-h-7! px-2!"
              onClick={() => {
                void databaseActions.change(databaseId, {
                  do: "view.change",
                  id: view.id,
                  set: { filter, sorts },
                });
                mineActions.dropDraft(key);
              }}
            >
              Save for everyone
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function RuleChip({
  rule,
  onChange,
}: {
  rule: Rule;
  onChange: (rule: Rule | null) => void;
}) {
  const { databaseId, database, world } = useViewHere();
  const { columns } = database.props;
  const column = columns.find((c) => c.id === rule.column);
  // One that says nothing yet was just added, and is filled in next.
  const [isNew] = useState(rule.value === null);
  if (!column) return null;
  return (
    <Chip
      icon="filter"
      words={ruleWords(rule, column, world.kindOf(databaseId, column), world)}
      label="Filter"
      startOpen={isNew}
    >
      <div className="flex w-[26rem] max-w-[calc(100vw-24px)] items-center gap-1 p-1">
        <div className="min-w-0 flex-1">
          <RuleLine
            databaseId={databaseId}
            columns={columns}
            world={world}
            rule={rule}
            isNew={isNew}
            onChange={onChange}
          />
        </div>
        <button
          type="button"
          className="b-tool"
          aria-label="Take this filter out"
          onClick={() => onChange(null)}
        >
          <FaIcon name="trash" className="h-3.5 w-3.5" />
        </button>
      </div>
    </Chip>
  );
}

function Chip({
  icon,
  words,
  label,
  startOpen = false,
  children,
}: {
  icon: "filter" | "arrowUp" | "arrowDown";
  words: string;
  label: string;
  startOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <Popup
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          className="b-db-chip"
          aria-label={`${label} ${words}`}
        >
          <FaIcon name={icon} className="h-3 w-3 shrink-0" />
          <span className="truncate">{words}</span>
          <FaIcon name="chevronDown" className="h-2 w-2 shrink-0" />
        </button>
      }
    >
      {children}
    </Popup>
  );
}
