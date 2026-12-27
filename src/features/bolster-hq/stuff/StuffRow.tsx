import { FaIcon } from "../components/FaIcon";
import { UnreadCount } from "../components/sidebar/SidebarChannels";
import { ROW_PX } from "../files/drive/SidebarFile";
import { DropMenu, type MenuEntry } from "../files/ui/Menu";
import { isTauriRuntime, openExternalUrl } from "../platform/bridge";
import type { StuffSpot } from "./drag";
import { AddButton } from "../files/drive/AddButton";
import { isFolder, type StuffRow as Row } from "./tree";
import { useStuff } from "./useStuff";
import type { ShownThing } from "./useThings";

const INDENT_PX = 14;

/** One line of "Stuff" that is not a file. It looks like those, see SidebarFile. */
export function StuffRow({
  id,
  row,
  active,
  current,
  dragged,
  over,
  unread,
  entries,
  add,
  onToggle,
  onOpen,
  onPointerDown,
}: {
  id: string;
  row: Row<ShownThing>;
  active: boolean;
  /** The keyboard is here. */
  current: boolean;
  dragged: boolean;
  over: StuffSpot["kind"] | null;
  /** New messages in it, for a closed one. */
  unread: number;
  /** What the menu on the right offers. Without any there is none. */
  entries: MenuEntry[];
  /** What can be made or put in it, for one that holds other things. */
  add?: MenuEntry[];
  onToggle: () => void;
  onOpen: () => void;
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  const { thing, title, open, depth } = row;
  const isPrivateFolder = useStuff((s) =>
    isFolder(row.id)
      ? Boolean(s.places.find((p) => p.id === row.id)?.private)
      : false,
  );
  const count = (thing?.unread ?? 0) + unread;
  const label = (
    <>
      {/* As wide as the icon of a file, which is a button. */}
      <span className="w-6 shrink-0 grid place-items-center">
        {isFolder(row.id) ? (
          <FaIcon name={open ? "folderOpen" : "folder"} className="w-4 h-4" />
        ) : (
          thing?.icon
        )}
      </span>
      <span
        className={`truncate ${isFolder(row.id) || thing?.medium ? "font-medium" : ""}`}
      >
        {title}
      </span>
    </>
  );
  const rightBadges =
    thing?.end || isPrivateFolder || count > 0 ? (
      <span className="shrink-0 pr-1.5 flex items-center gap-1">
        {isPrivateFolder && (
          <FaIcon name="lock" className="w-3 h-3 shrink-0 opacity-55" />
        )}
        {thing?.end}
        <UnreadCount count={count} />
      </span>
    ) : null;
  const face = "flex-1 min-w-0 h-full flex items-center gap-1 text-left";
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: the tree keeps the focus and says which line it is on
    <div
      id={id}
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={open ?? undefined}
      aria-selected={active}
      onPointerDown={(e) => {
        if (!(e.target as Element).closest("[data-no-drag]")) onPointerDown(e);
      }}
      className={`group relative flex items-center rounded-(--b-radius) text-sm select-none ${active ? "" : "b-hover-btn"}`}
      style={{
        height: ROW_PX,
        paddingLeft: 4 + depth * INDENT_PX,
        background: active
          ? "var(--b-nav-active-bg)"
          : over === "into"
            ? "var(--b-selected-bg)"
            : undefined,
        color: active ? "var(--b-nav-active-fg)" : "var(--b-pitch)",
        boxShadow:
          over === "into"
            ? "inset 0 0 0 1.5px var(--b-focus)"
            : current
              ? "inset 0 0 0 2px var(--b-focus)"
              : undefined,
        opacity: dragged ? 0.45 : undefined,
      }}
    >
      {open === null ? (
        <span className="w-5 shrink-0" />
      ) : (
        <button
          type="button"
          tabIndex={-1}
          data-no-drag
          aria-label={`${open ? "Close" : "Open"} ${title}`}
          onClick={onToggle}
          className="w-5 h-6 grid place-items-center shrink-0 rounded-(--b-radius-control)"
          style={{ color: "var(--b-pitch-500)" }}
        >
          <FaIcon
            name="chevronRight"
            className={`w-2.5 h-2.5 transition-transform ${open ? "rotate-90" : ""}`}
          />
        </button>
      )}
      {thing?.href ? (
        <a
          href={thing.href}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={-1}
          draggable={false}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey) {
              if (isTauriRuntime() && thing.href) {
                e.preventDefault();
                void openExternalUrl(thing.href);
              }
              return;
            }
            e.preventDefault();
            onOpen();
          }}
          className={face}
        >
          {label}
        </a>
      ) : (
        <button
          type="button"
          tabIndex={-1}
          title={thing?.tooltip}
          onClick={onOpen}
          className={face}
        >
          {label}
        </button>
      )}
      {entries.length > 0 && (
        <span
          data-no-drag
          className="hidden group-hover:flex focus-within:flex has-[[data-state=open]]:flex items-center shrink-0"
        >
          <DropMenu entries={entries}>
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Actions for ${title}`}
              title="More"
              className="b-icon-btn b-icon-btn-sm b-hover-btn"
              style={{ color: "var(--b-pitch-600)" }}
            >
              <FaIcon name="ellipsis" className="w-3.5 h-3.5" />
            </button>
          </DropMenu>
          {add && <AddButton title={title} entries={add} />}
        </span>
      )}
      {rightBadges}
    </div>
  );
}
