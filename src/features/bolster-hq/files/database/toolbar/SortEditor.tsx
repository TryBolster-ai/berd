import { FaIcon } from "../../../components/FaIcon";
import type { Column, Sort } from "../model";
import { Choice } from "../ui/Choice";
import { TYPES } from "../ui/icons";
import { SortableList } from "../ui/SortableList";

/** What rows are sorted by. The first counts most, and the next ones decide between
    rows that are the same in it. */
export function SortEditor({
  sorts,
  columns,
  onChange,
}: {
  sorts: Sort[];
  columns: Column[];
  onChange: (sorts: Sort[]) => void;
}) {
  const left = columns.filter((c) => !sorts.some((s) => s.column === c.id));
  const items = sorts.map((s) => ({ ...s, id: s.column }));
  const nameOf = (id: string) => columns.find((c) => c.id === id)?.name ?? "";
  const change = (id: string, to: Partial<Sort>) =>
    onChange(sorts.map((s) => (s.column === id ? { ...s, ...to } : s)));
  return (
    <div className="w-80 max-w-[calc(100vw-24px)] p-1">
      <SortableList
        items={items}
        nameOf={(s) => nameOf(s.id)}
        onMove={(id, before) => {
          const moved = sorts.find((s) => s.column === id);
          const rest = sorts.filter((s) => s.column !== id);
          const at = rest.findIndex((s) => s.column === before);
          if (moved)
            onChange(rest.toSpliced(at < 0 ? rest.length : at, 0, moved));
        }}
      >
        {(sort) => (
          <div className="flex items-center gap-1.5 py-0.5">
            <Choice
              label="Column"
              className="min-w-0 flex-1"
              items={columns
                .filter((c) => c.id === sort.id || left.includes(c))
                .map((c) => ({
                  id: c.id,
                  name: c.name,
                  icon: TYPES[c.type].icon,
                }))}
              value={sort.id}
              onChange={(column) => change(sort.id, { column })}
            />
            <Choice
              label="Order"
              items={[
                { id: "up", name: "Up" },
                { id: "down", name: "Down" },
              ]}
              value={sort.down ? "down" : "up"}
              onChange={(way) => change(sort.id, { down: way === "down" })}
            />
            <button
              type="button"
              className="b-tool"
              aria-label={`Stop sorting by ${nameOf(sort.id)}`}
              onClick={() =>
                onChange(sorts.filter((s) => s.column !== sort.id))
              }
            >
              <FaIcon name="x" className="h-3 w-3" />
            </button>
          </div>
        )}
      </SortableList>
      {left.length > 0 && (
        <Choice
          label="Sort by"
          placeholder="Sort by"
          items={left.map((c) => ({
            id: c.id,
            name: c.name,
            icon: TYPES[c.type].icon,
          }))}
          value={null}
          onChange={(column) => onChange([...sorts, { column, down: false }])}
        />
      )}
    </div>
  );
}
