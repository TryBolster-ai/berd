import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import { tellDone, tellProblem } from "../../drive/tell";
import { fileLink } from "../../links";
import { type MenuEntry, Popup, RightClickMenu } from "../../ui/Menu";
import { newId, type View, VIEW_TYPES, type ViewType } from "../model";
import { databaseActions } from "../store/actions";
import { dragInList } from "../ui/drag";
import { VIEWS } from "../ui/icons";
import { openMenuFrom } from "../ui/menuAt";

/** A view without a name of its own is called by what it is. */
export const viewName = (view: Pick<View, "name" | "type">) =>
  view.name || VIEWS[view.type].name;

/** The views of a database, side by side. The open one has a menu. */
export function ViewTabs({
  databaseId,
  views,
  open,
  place,
  readOnly,
  onOpen,
  onSettings,
}: {
  databaseId: string;
  views: View[];
  open: View;
  place: string | null;
  readOnly: boolean;
  onOpen: (viewId: string) => void;
  onSettings: () => void;
}) {
  const [naming, setNaming] = useState<string | null>(null);
  const change = databaseActions.change;

  const add = (view: Partial<View> & { type: ViewType }) => {
    const id = newId();
    void change(databaseId, { do: "view.add", view: { ...view, id, place } });
    onOpen(id);
    return id;
  };

  const menu = (view: View): MenuEntry[] => [
    {
      label: "Rename",
      icon: "pencil",
      onSelect: () => setNaming(view.id),
    },
    { label: "Settings", icon: "settings", onSelect: onSettings },
    {
      label: "Duplicate",
      icon: "copy",
      onSelect: () => add({ ...view, name: `${viewName(view)} 2` }),
    },
    {
      label: "Copy link",
      icon: "link",
      onSelect: () =>
        navigator.clipboard
          .writeText(fileLink(databaseId, `view:${view.id}`))
          .then(() => tellDone("Link copied"), tellProblem),
    },
    "line",
    {
      label: "Delete",
      icon: "trash",
      danger: true,
      disabled: views.length < 2,
      onSelect: () => {
        const next = views.find((v) => v.id !== view.id);
        if (next) onOpen(next.id);
        void change(databaseId, { do: "view.remove", id: view.id });
      },
    },
  ];

  return (
    <div data-list="" className="b-db-tabs b-no-scrollbar">
      {views.map((view) =>
        naming === view.id ? (
          <span key={view.id} className="w-36 shrink-0">
            <TabName
              view={view}
              onDone={(name) => {
                setNaming(null);
                if (name && name !== view.name)
                  void change(databaseId, {
                    do: "view.change",
                    id: view.id,
                    set: { name },
                  });
              }}
            />
          </span>
        ) : (
          <Tab
            key={view.id}
            view={view}
            isOpen={view.id === open.id}
            entries={readOnly ? [] : menu(view)}
            onOpen={() => onOpen(view.id)}
            onMove={(before) =>
              void change(databaseId, { do: "view.move", id: view.id, before })
            }
          />
        ),
      )}
      {!readOnly && <NewView onPick={(type) => add({ type })} />}
    </div>
  );
}

/** Opens its view, and when that is open already, its menu. */
function Tab({
  view,
  isOpen,
  entries,
  onOpen,
  onMove,
}: {
  view: View;
  isOpen: boolean;
  /** Empty for whoever may only look. */
  entries: MenuEntry[];
  onOpen: () => void;
  onMove: (before: string | null) => void;
}) {
  const canChange = entries.length > 0;
  const own = useRef<HTMLButtonElement>(null);
  // Only the line of tabs moves, and never the page that the database is in.
  useEffect(() => {
    const line = own.current?.closest("[data-list]");
    if (!isOpen || !own.current || !line) return;
    const [tab, seen] = [own.current, line].map((e) =>
      e.getBoundingClientRect(),
    );
    if (tab.left < seen.left) line.scrollLeft -= seen.left - tab.left;
    else if (tab.right > seen.right)
      line.scrollLeft += tab.right - seen.right + tab.width / 2;
  }, [isOpen]);
  const tab = (
    <button
      ref={own}
      type="button"
      data-item={view.id}
      aria-current={isOpen ? "page" : undefined}
      aria-haspopup={isOpen && canChange ? "menu" : undefined}
      className={cn("b-db-tab", isOpen && "is-open")}
      onClick={(e) => {
        if (!isOpen) onOpen();
        else if (canChange) openMenuFrom(e.currentTarget);
      }}
      onPointerDown={(e) => {
        const list = e.currentTarget.closest<HTMLElement>("[data-list]");
        if (canChange && list)
          dragInList(e, {
            list,
            look: e.currentTarget,
            axis: "x",
            onMove: (before) => before !== view.id && onMove(before),
          });
      }}
    >
      <FaIcon name={VIEWS[view.type].icon} className="h-3.5 w-3.5" />
      <span className="max-w-40 truncate">{viewName(view)}</span>
    </button>
  );
  return canChange ? (
    <RightClickMenu entries={entries}>{tab}</RightClickMenu>
  ) : (
    tab
  );
}

function TabName({
  view,
  onDone,
}: {
  view: View;
  onDone: (name: string | null) => void;
}) {
  const [name, setName] = useState(viewName(view));
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: they asked to rename it
      autoFocus
      aria-label="Name of the view"
      className="b-input w-full px-2 py-1"
      value={name}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => onDone(name.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") onDone(name.trim());
        if (e.key === "Escape") onDone(null);
      }}
    />
  );
}

/** The kinds of views, with what each is for. */
export function NewView({ onPick }: { onPick: (type: ViewType) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popup
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button type="button" className="b-tool" aria-label="Add a view">
          <FaIcon name="plus" className="h-3.5 w-3.5" />
        </button>
      }
    >
      <div className="w-56">
        {VIEW_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className="b-db-line w-full"
            onClick={() => {
              setOpen(false);
              onPick(type);
            }}
          >
            <FaIcon name={VIEWS[type].icon} className="h-3.5 w-3.5" />
            <span>{VIEWS[type].name}</span>
            <span className="b-db-quiet truncate text-xs">
              {VIEWS[type].hint}
            </span>
          </button>
        ))}
      </div>
    </Popup>
  );
}
