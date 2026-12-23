import { type ReactNode, useState } from "react";
import { AppLogo } from "../../apps/AppLogo";
import { placesAfterMove } from "../../lib/sidebarLayout";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { SidebarItem } from "../../types";
import { FaIcon } from "../FaIcon";
import { useMyChannels } from "./SidebarChannels";

/* Arranges the sidebar for the whole company. Each move, name and removal is
   saved as it is made, so there is nothing to save at the end and two people can
   arrange different things at once.

   Files keep their folder order, and only the section as a whole moves. */
export function SidebarEditor({
  items,
  onDone,
}: {
  items: SidebarItem[];
  onDone: () => void;
}) {
  const change = useBolsterHqStore((s) => s.changeSidebar);
  const save = (item: SidebarItem, patch: Partial<SidebarItem>) =>
    change([{ item, patch }]);
  const remove = useBolsterHqStore((s) => s.removeSidebarItem);
  const place = useBolsterHqStore((s) => s.placeChannels);
  const switchView = useBolsterHqStore((s) => s.switchView);
  const channels = useMyChannels();

  const move = (id: string, to: number) => {
    const places = new Map(
      placesAfterMove(items, id, to).map((p) => [p.id, p.position]),
    );
    change(
      items
        .filter((i) => places.has(i.id))
        .map((item) => ({ item, patch: { position: places.get(item.id) } })),
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-mod-safe>
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-2.5 space-y-1">
        <p
          className="px-2.5 pb-2 text-xs"
          style={{ color: "var(--b-pitch-600)" }}
        >
          Everyone sees these changes.
        </p>
        <SortableList items={items} onMove={move}>
          {(item) => (
            <>
              <NameInput
                item={item}
                onSave={(title) => save(item, { title })}
              />
              {item.kind === "link" ? (
                <SmallButton
                  label={`Remove ${item.title}`}
                  onClick={() => remove(item.id)}
                  icon="x"
                />
              ) : (
                <button
                  type="button"
                  aria-pressed={item.hidden}
                  onClick={() => save(item, { hidden: !item.hidden })}
                  className="shrink-0 px-1.5 py-1 rounded-(--b-radius) text-xs b-hover-btn"
                  style={{ color: "var(--b-pitch-600)" }}
                  aria-label={`${item.hidden ? "Show" : "Hide"} ${item.title}`}
                >
                  {item.hidden ? "Show" : "Hide"}
                </button>
              )}
            </>
          )}
        </SortableList>

        {channels.length > 1 && (
          <div className="pt-3 space-y-1">
            <div className="b-nav-heading px-2.5 py-1">Channel order</div>
            <SortableList
              items={channels.map((c) => ({ ...c, title: c.name }))}
              onMove={(id, to) => place(placesAfterMove(channels, id, to))}
            >
              {(c) => <span className="flex-1 min-w-0 truncate">{c.name}</span>}
            </SortableList>
          </div>
        )}
      </div>
      <div className="shrink-0 p-2.5 flex gap-2">
        <button
          type="button"
          onClick={() => switchView("apps")}
          className="b-btn b-btn-secondary flex-1"
        >
          Add app
        </button>
        <button
          type="button"
          onClick={onDone}
          className="b-btn b-btn-bolster flex-1"
        >
          Done
        </button>
      </div>
    </div>
  );
}

function SortableList<T extends { id: string; title: string }>({
  items,
  onMove,
  children,
}: {
  items: T[];
  onMove: (id: string, to: number) => void;
  children: (item: T) => ReactNode;
}) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const from = items.findIndex((i) => i.id === dragged);
  const stop = () => {
    setDragged(null);
    setOver(null);
  };

  return (
    <ul className="space-y-0.5">
      {items.map((item, i) => (
        <li
          key={item.id}
          onDragOver={(e) => {
            if (from < 0) return;
            e.preventDefault();
            setOver(i);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (from >= 0 && from !== i) onMove(items[from].id, i);
            stop();
          }}
          className="flex items-center gap-1 rounded-(--b-radius) text-sm"
          style={{
            color: "var(--b-pitch)",
            opacity: dragged === item.id ? 0.4 : 1,
            // The line shows the side it will land on.
            boxShadow:
              over === i && from >= 0 && from !== i
                ? `inset 0 ${from < i ? "-2px" : "2px"} 0 var(--b-blueprint)`
                : undefined,
          }}
        >
          <span
            draggable
            aria-hidden="true"
            title="Drag to move"
            onDragStart={(e) => {
              setDragged(item.id);
              e.dataTransfer.effectAllowed = "move";
              // Firefox only starts a drag that carries something.
              e.dataTransfer.setData("text/plain", item.title);
              const row = e.currentTarget.closest("li");
              if (row) e.dataTransfer.setDragImage(row, 10, 10);
            }}
            onDragEnd={stop}
            className="shrink-0 px-1 py-2 cursor-grab"
            style={{ color: "var(--b-pitch-500)" }}
          >
            <FaIcon name="moreVertical" className="w-3 h-3" />
          </span>
          {children(item)}
          {/* For keyboards and touch, where dragging does not work. */}
          <SmallButton
            label={`Move ${item.title} up`}
            icon="arrowUp"
            disabled={i === 0}
            onClick={() => onMove(item.id, i - 1)}
          />
          <SmallButton
            label={`Move ${item.title} down`}
            icon="arrowDown"
            disabled={i === items.length - 1}
            onClick={() => onMove(item.id, i + 1)}
          />
        </li>
      ))}
    </ul>
  );
}

function SmallButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: "arrowUp" | "arrowDown" | "x";
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="shrink-0 p-1 rounded-(--b-radius) b-hover-btn disabled:opacity-30"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name={icon} className="w-3 h-3" />
    </button>
  );
}

/* Saved on leaving the field. An empty name brings back the item's own. */
function NameInput({
  item,
  onSave,
}: {
  item: SidebarItem;
  onSave: (title: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <>
      {item.kind === "link" && (
        <AppLogo appId={item.appId} name={item.title} size={20} />
      )}
      <input
        type="text"
        value={draft ?? item.title}
        maxLength={60}
        aria-label={`Name of ${item.title}`}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(null);
        }}
        onBlur={() => {
          const title = draft?.trim();
          // An added app has no other name to go back to.
          if (
            title !== undefined &&
            title !== item.title &&
            (title || item.kind !== "link")
          )
            onSave(title);
          setDraft(null);
        }}
        className="flex-1 min-w-0 bg-transparent px-1 py-1.5 rounded-(--b-radius) truncate"
        style={{ opacity: item.hidden ? 0.5 : 1 }}
      />
    </>
  );
}
