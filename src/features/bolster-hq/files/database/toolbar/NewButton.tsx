import { useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { FileIcon } from "../../FileIcon";
import { titleOf } from "../../types";
import { DropMenu, Popup } from "../../ui/Menu";
import { databaseActions } from "../store/actions";
import { useViewHere } from "../ViewContext";

/** Adds a row, or one that starts from a template. The arrow beside it opens the
    templates, which whoever may change the database can make and change. */
export function NewButton() {
  const { databaseId, database, view, addRow, openRow } = useViewHere();
  const { templates } = database;
  const [open, setOpen] = useState(false);
  const setDefault = (template: string | null) =>
    void databaseActions.change(databaseId, {
      do: "view.change",
      id: view.id,
      set: { template },
    });
  const add = (template?: string | null) => {
    setOpen(false);
    const id = addRow({ template });
    if (id) openRow(id);
  };
  const isDefault = (id: string) => view.template === id;

  return (
    <div className="flex shrink-0">
      <button
        type="button"
        className="b-btn b-btn-bolster rounded-r-none! px-2.5!"
        onClick={() => add()}
      >
        New
      </button>
      <Popup
        align="end"
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button
            type="button"
            className="b-btn b-btn-bolster rounded-l-none! px-1.5!"
            style={{ boxShadow: "inset 1px 0 0 var(--b-header-border)" }}
            aria-label="Templates"
          >
            <FaIcon name="chevronDown" className="h-2.5 w-2.5" />
          </button>
        }
      >
        <div className="w-64">
          <p className="b-db-quiet px-2.5 pt-1.5 pb-1 text-xs">
            Start a row from
          </p>
          <button
            type="button"
            className="b-db-line w-full"
            onClick={() => add(null)}
          >
            <FaIcon name="fileText" className="h-3.5 w-3.5" />
            An empty page
          </button>
          {templates.map((t) => (
            <div key={t.id} className="flex items-center">
              <button
                type="button"
                className="b-db-line min-w-0 flex-1"
                onClick={() => add(t.id)}
              >
                <FileIcon file={t} className="h-3.5 w-3.5 text-[13px]" />
                <span className="truncate">{titleOf(t)}</span>
                {isDefault(t.id) && (
                  <span className="b-db-quiet shrink-0 text-xs">Default</span>
                )}
              </button>
              <DropMenu
                entries={[
                  {
                    label: "Edit",
                    icon: "pencil",
                    onSelect: () => {
                      setOpen(false);
                      openRow(t.id);
                    },
                  },
                  {
                    label: isDefault(t.id)
                      ? "No longer use for new rows here"
                      : "Use for new rows in this view",
                    icon: "bookmark",
                    onSelect: () => setDefault(isDefault(t.id) ? null : t.id),
                  },
                  "line",
                  {
                    label: "Delete",
                    icon: "trash",
                    danger: true,
                    onSelect: () => {
                      databaseActions.trash(databaseId, [t.id]);
                    },
                  },
                ]}
              >
                <button
                  type="button"
                  className="b-tool"
                  aria-label={`More for ${titleOf(t)}`}
                >
                  <FaIcon name="ellipsis" className="h-3.5 w-3.5" />
                </button>
              </DropMenu>
            </div>
          ))}
          <button
            type="button"
            className="b-db-line w-full"
            onClick={() => {
              setOpen(false);
              const { ids } = databaseActions.addRows(
                databaseId,
                // Without a name, which is the first thing to type then.
                [{}],
                { asTemplate: true },
              );
              if (ids[0]) openRow(ids[0]);
            }}
          >
            <FaIcon name="plus" className="h-3.5 w-3.5" />
            New template
          </button>
        </div>
      </Popup>
    </div>
  );
}
