import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { ErrorText, errorMessage, FieldInput } from "./fields";
import { defaultGroupKey, groupItems, searchItems } from "./groupItems";
import { ListNeeds } from "./ListNeeds";
import type { HqList, ListField, ListItem } from "./types";
import { useWorkflows, workflowApi } from "./useWorkflows";

/* A channel's list, such as its bug tracker, as a grouped table. */
export function ListView({ list }: { list: HqList }) {
  const items = useWorkflows((s) => s.items[list.id]);
  const loadItems = useWorkflows((s) => s.loadItems);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [groupKey, setGroupKey] = useState(() => defaultGroupKey(list));
  const [closed, setClosed] = useState<string[]>([]);
  const [editing, setEditing] = useState<ListItem | "new" | null>(null);

  useEffect(() => {
    loadItems(list.id).catch((err) => setError(errorMessage(err)));
  }, [list.id, loadItems]);

  const columns = list.fields.filter(
    (f) => !f.hidden && f.type !== "textarea" && f.key !== groupKey,
  );
  const groups = groupItems(list, searchItems(items ?? [], query), groupKey);

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-5 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="b-h text-2xl mr-auto">{list.name}</h2>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
          aria-label={`Search ${list.name}`}
          className="b-input px-3 py-1.5 text-sm w-48"
        />
        <select
          value={groupKey}
          onChange={(e) => setGroupKey(e.target.value)}
          aria-label="Group by"
          className="b-input px-3 py-1.5 text-sm"
        >
          <option value="">No groups</option>
          {list.fields
            .filter((f) => f.type === "select" && !f.hidden)
            .map((f) => (
              <option key={f.key} value={f.key}>
                Group by {f.label.toLowerCase()}
              </option>
            ))}
        </select>
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="b-btn b-btn-bolster"
        >
          <FaIcon name="plus" className="w-3.5 h-3.5" />
          Add item
        </button>
      </div>
      <ListNeeds list={list} />
      <ErrorText>{error}</ErrorText>
      {items && groups.length === 0 && (
        <div
          className="b-card p-8 text-center text-sm"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {query ? "Nothing matches your search." : "No items yet."}
        </div>
      )}
      {groups.map((group) => {
        const open = !closed.includes(group.name);
        return (
          <section key={group.name} className="b-card overflow-hidden">
            <button
              type="button"
              aria-expanded={open}
              onClick={() =>
                setClosed((c) =>
                  open ? [...c, group.name] : c.filter((n) => n !== group.name),
                )
              }
              className="w-full flex items-center gap-2 px-4 py-3 text-left"
            >
              <FaIcon
                name="chevronDown"
                className={`w-3 h-3 transition-transform ${open ? "" : "-rotate-90"}`}
              />
              <span className="b-h text-base">{group.name}</span>
              <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
                {group.items.length}
              </span>
            </button>
            {open && (
              <div className="overflow-x-auto b-scroll">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr style={{ color: "var(--b-pitch-500)" }}>
                      {columns.map((c) => (
                        <th
                          key={c.key}
                          className="px-4 py-2 text-xs font-medium whitespace-nowrap"
                        >
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((item) => (
                      <tr
                        key={item.id}
                        style={{ borderTop: "1px solid var(--b-line-card)" }}
                      >
                        {columns.map((c, i) => (
                          <td
                            key={c.key}
                            className="px-4 py-2.5 whitespace-nowrap"
                          >
                            {i === 0 ? (
                              <button
                                type="button"
                                onClick={() => setEditing(item)}
                                className="font-medium text-left whitespace-normal min-w-56 hover:underline"
                                style={{ color: "var(--b-pitch)" }}
                              >
                                {item.values[c.key] || "Untitled"}
                              </button>
                            ) : (
                              <Cell field={c} value={item.values[c.key]} />
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      {editing && (
        <ItemDialog
          list={list}
          item={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function Cell({ field, value }: { field: ListField; value?: string }) {
  if (!value) return null;
  // Only web links open. Anyone can type into a list, so other kinds stay text.
  if (field.type === "url" && /^https?:\/\//i.test(value)) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noreferrer"
        className="hover:underline"
        style={{ color: "var(--b-blueprint)" }}
      >
        {value.split("/").pop() ? `#${value.split("/").pop()}` : "Open"}
      </a>
    );
  }
  if (field.type === "select") {
    return (
      <span
        className="px-2 py-0.5 rounded-(--b-radius-control) text-xs font-medium"
        style={{ background: "var(--b-cement-200)", color: "var(--b-pitch)" }}
      >
        {value}
      </span>
    );
  }
  return <span style={{ color: "var(--b-body)" }}>{value}</span>;
}

function ItemDialog({
  list,
  item,
  onClose,
}: {
  list: HqList;
  item: ListItem | null;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const run = async (work: () => Promise<void>) => {
    try {
      await work();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <HqDialog
      title={item ? (item.values[list.fields[0].key] ?? "Item") : "Add item"}
      onClose={onClose}
      footer={
        <>
          {item && (
            <button
              type="button"
              onClick={() =>
                void run(() => workflowApi.deleteItem(list.id, item.id))
              }
              className="b-btn b-btn-ghost mr-auto"
              style={{ color: "var(--b-danger-ink)" }}
            >
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              void run(() =>
                // Only what was edited is sent, so a workflow's change to
                // another field while this was open is kept.
                workflowApi.saveItem(list.id, item?.id ?? null, values),
              )
            }
            className="b-btn b-btn-bolster"
          >
            Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {list.fields
          .filter((f) => !f.hidden)
          .map((field) => (
            <FieldInput
              key={field.key}
              field={field}
              optionalHint={false}
              value={values[field.key] ?? item?.values[field.key] ?? ""}
              onChange={(v) => setValues((s) => ({ ...s, [field.key]: v }))}
            />
          ))}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
