import type { ComponentProps } from "react";
import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqFile } from "../types";
import { DropMenu, type MenuEntry } from "../ui/Menu";
import {
  CHANGED_NAMES,
  type Changed,
  hasFilters,
  KIND_GROUPS,
  type KindGroup,
} from "./filters";
import {
  type Column,
  type Moment,
  MOMENT_NAMES,
  nextSort,
  type Sort,
} from "./sorting";
import { driveActions, useDrive, useLooks } from "./useDrive";

/** Narrows any list down. Only what the list has is offered.

    The kinds are pills, as in Bolster's Drive (release 1010): All, Docs, Sheets and so
    on, and only those the list has. They used to be a Type menu with every kind. */
export function FilterBar({
  files,
  moment,
  sort,
  onSort,
}: {
  /** The list before it is narrowed down. */
  files: HqFile[];
  moment: Moment;
  sort: Sort;
  /** The grid has no columns to click. Null when the order is fixed. */
  onSort: ((sort: Sort) => void) | null;
}) {
  const filters = useDrive((s) => s.filters);
  const people = useBolsterHqStore((s) => s.people);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const { view } = useLooks();

  const kinds = new Set(files.map((f) => f.kind));
  const here = new Set(files.flatMap((f) => [f.ownerId, f.updatedBy]));
  const groups = (Object.keys(KIND_GROUPS) as KindGroup[]).filter(
    (g) =>
      filters.group === g || KIND_GROUPS[g].kinds.some((k) => kinds.has(k)),
  );
  const who: MenuEntry[] = people
    .filter((p) => here.has(p.id) || filters.person === p.id)
    .sort((a, b) => Number(b.id === me) - Number(a.id === me))
    .map((p) => ({
      label: p.id === me ? `${p.name} (me)` : p.name,
      checked: filters.person === p.id,
      onSelect: () =>
        driveActions.filter({ person: filters.person === p.id ? null : p.id }),
    }));
  const when: MenuEntry[] = (Object.keys(CHANGED_NAMES) as Changed[]).map(
    (c) => ({
      label: CHANGED_NAMES[c],
      checked: filters.changed === c,
      onSelect: () =>
        driveActions.filter({ changed: filters.changed === c ? null : c }),
    }),
  );
  const columns: Partial<Record<Column, string>> = {
    title: "Name",
    [moment]: MOMENT_NAMES[moment],
    owner: "Owner",
    size: "Size",
  };
  const orders: MenuEntry[] = (Object.keys(columns) as Column[]).map((by) => ({
    label: columns[by] ?? "",
    checked: sort.by === by,
    onSelect: () => onSort?.(nextSort(sort, by)),
  }));

  return (
    <div className="flex items-center gap-1.5 min-h-9">
      <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto b-no-scrollbar">
        {groups.length > 1 && (
          <fieldset
            aria-label="Kind"
            className="flex shrink-0 items-center gap-0.5 p-0.5 rounded-lg"
            style={{ background: "var(--b-cement-200)" }}
          >
            {[null, ...groups].map((g) => {
              const on = filters.group === g && !filters.type;
              return (
                <button
                  key={g ?? "all"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => driveActions.filter({ group: g, type: null })}
                  className="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap"
                  style={{
                    background: on ? "var(--b-white)" : undefined,
                    boxShadow: on ? "var(--b-shadow-xs)" : undefined,
                    color: on ? "var(--b-pitch)" : "var(--b-pitch-500)",
                  }}
                >
                  {g ? KIND_GROUPS[g].name : "All"}
                </button>
              );
            })}
          </fieldset>
        )}
        <DropMenu entries={who} align="start">
          <Chip
            name="Person"
            value={
              filters.person &&
              (people.find((p) => p.id === filters.person)?.name ?? "Someone")
            }
          />
        </DropMenu>
        <DropMenu entries={when} align="start">
          <Chip
            name="Changed"
            value={filters.changed && CHANGED_NAMES[filters.changed]}
          />
        </DropMenu>
        {hasFilters(filters) && (
          <button
            type="button"
            className="b-btn b-btn-ghost shrink-0"
            onClick={driveActions.clearFilters}
          >
            Clear
          </button>
        )}
      </div>
      <div className="flex-1" />
      {onSort && view === "grid" && (
        <DropMenu entries={orders}>
          <button
            type="button"
            className="b-btn b-btn-ghost shrink-0"
            title="Change the order"
          >
            <FaIcon name="sort" className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{columns[sort.by]}</span>
          </button>
        </DropMenu>
      )}
    </div>
  );
}

/** Says what it filters by, and by what once something is chosen. */
function Chip({
  name,
  value,
  ...rest
}: Omit<ComponentProps<"button">, "value"> & {
  name: string;
  value: string | null;
}) {
  return (
    <button
      type="button"
      {...rest}
      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-(--b-radius) text-xs font-medium whitespace-nowrap shrink-0 b-hover-btn"
      style={{
        border: `1px solid ${value ? "transparent" : "var(--b-line-input)"}`,
        background: value ? "var(--b-selected-bg)" : undefined,
        color: "var(--b-pitch)",
      }}
    >
      {value ? (
        <>
          <span className="sr-only">{name}: </span>
          {value}
        </>
      ) : (
        name
      )}
      <FaIcon
        name="chevronDown"
        className="w-2.5 h-2.5"
        style={{ color: "var(--b-pitch-500)" }}
      />
    </button>
  );
}
