import { memo, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { UnreadCount } from "../../components/sidebar/SidebarChannels";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { holdsFiles } from "../kinds";
import { IconChoices } from "../later";
import { canDo, type HqFile, titleOf } from "../types";
import { type MenuEntry, Popup } from "../ui/Menu";
import { makeNew } from "./actions";
import { AddButton } from "./AddButton";
import { isOver, startDrag, useDrag } from "./drag";
import { FileMenuButton } from "./FileMenu";
import { LineIcon } from "./LineIcon";
import { setFoldersOpen } from "./openFolders";

export const ROW_PX = 32;
const INDENT_PX = 14;

export const openFromSidebar = (file: HqFile) => {
  // Someone who opens a folder wants to see what is in it, here too.
  if (file.kind === "folder") setFoldersOpen([file.id], true);
  useBolsterHqStore.getState().openFile(file.id);
};

/** One file in the sidebar, in the tree or among the favourites. Drawn again only when
    it changes itself, because the sidebar hears of every change to any file. */
export const SidebarFile = memo(function SidebarFile({
  id,
  file,
  depth = 0,
  open = null,
  current = false,
  inTree = false,
  inOrder = inTree,
  into = false,
  unread = 0,
  add,
  more,
  ownMove,
  leave,
}: {
  id?: string;
  file: HqFile;
  depth?: number;
  /** Null when there is nothing in it to show. */
  open?: boolean | null;
  /** The keyboard is here. */
  current?: boolean;
  inTree?: boolean;
  /** Whether files can go before and after it, in the folder it is in. */
  inOrder?: boolean;
  /** Something else than a file is held over it, to go in it. */
  into?: boolean;
  /** New messages in channels that are in it, where it can hold those. */
  unread?: number;
  /** All that can go in it, where that is more than files. Otherwise the "+" makes a
      page. */
  add?: MenuEntry[];
  /** What else its menu has here. */
  more?: (file: HqFile) => MenuEntry[];
  /** See `MenuPlace`. */
  ownMove?: boolean;
  /** See `startDrag`. */
  leave?: () => () => void;
}) {
  const active = useBolsterHqStore(
    (s) => s.view === "file" && s.activeFileId === file.id,
  );
  const over = useDrag((s) => (inTree ? s.over : null));
  const dragged = useDrag((s) => s.files.some((f) => f.id === file.id));
  const lit = into || isOver(over, file.id);
  const mayAdd = canDo(file, "editor") && holdsFiles(file);
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a treeitem in the tree has them, and elsewhere they are left out
    <div
      id={id}
      role={inTree ? "treeitem" : undefined}
      aria-level={inTree ? depth + 1 : undefined}
      aria-expanded={open ?? undefined}
      aria-selected={inTree ? active : undefined}
      data-file-id={file.id}
      data-drop-into={inTree ? file.id : undefined}
      data-drop-order={inOrder ? "" : undefined}
      onPointerDown={(e) => {
        if (!(e.target as Element).closest("[data-no-drag]"))
          startDrag(e, () => [file], leave);
      }}
      className={`group relative h-8 flex items-center rounded-(--b-radius) text-sm select-none ${active ? "" : "b-hover-btn"}`}
      style={{
        paddingLeft: 4 + depth * INDENT_PX,
        background: active
          ? "var(--b-nav-active-bg)"
          : lit
            ? "var(--b-selected-bg)"
            : undefined,
        color: active ? "var(--b-nav-active-fg)" : "var(--b-pitch)",
        boxShadow: lit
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
          aria-label={`${open ? "Close" : "Open"} ${titleOf(file)}`}
          onClick={() => setFoldersOpen([file.id], !open)}
          className="w-5 h-6 grid place-items-center shrink-0 rounded-(--b-radius-control)"
          style={{ color: "var(--b-pitch-500)" }}
        >
          <FaIcon
            name="chevronRight"
            className={`w-2.5 h-2.5 transition-transform ${open ? "rotate-90" : ""}`}
          />
        </button>
      )}
      <RowIcon file={file} />
      <button
        type="button"
        tabIndex={inTree ? -1 : 0}
        aria-current={active ? "page" : undefined}
        onClick={() => openFromSidebar(file)}
        className="flex-1 min-w-0 h-full flex items-center gap-2 pl-1.5 text-left"
      >
        <span className="truncate">{titleOf(file)}</span>
        {file.everyone === null && (
          <FaIcon
            name="lock"
            className="w-2.5 h-2.5 shrink-0"
            style={{ color: "var(--b-pitch-500)" }}
          />
        )}
        {unread > 0 && (
          <span className="ml-auto pr-1.5 flex">
            <UnreadCount count={unread} />
          </span>
        )}
      </button>
      <span
        data-no-drag
        className="hidden group-hover:flex focus-within:flex has-[[data-state=open]]:flex items-center pr-1"
      >
        <FileMenuButton
          files={[file]}
          small
          addInside={holdsFiles(file)}
          more={more?.(file)}
          ownMove={ownMove}
        />
        {add && <AddButton title={titleOf(file)} entries={add} />}
        {!add && mayAdd && inTree && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Add a page in ${titleOf(file)}`}
            title="Add a page inside"
            onClick={() => {
              setFoldersOpen([file.id], true);
              void makeNew("page", { parentId: file.id });
            }}
            className="b-icon-btn b-icon-btn-sm b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="plus" className="w-3.5 h-3.5" />
          </button>
        )}
      </span>
      <DropLine
        at={
          isOver(over, file.id, "before")
            ? "top"
            : isOver(over, file.id, "after")
              ? "bottom"
              : null
        }
        indent={24 + depth * INDENT_PX}
      />
    </div>
  );
});

/** The icon, which a click changes, as in Notion. That could only be done above the name of
    an open page, where a button for it showed when the mouse was near, and few found it.
    For somebody who may only look, a click opens the file like one on its name. */
function RowIcon({ file }: { file: HqFile }) {
  const [open, setOpen] = useState(false);
  const mayChange = canDo(file, "editor");
  const button = (
    <button
      type="button"
      // The keyboard has it in the menu of the file.
      tabIndex={-1}
      aria-label={`${mayChange ? "Change icon of" : "Open"} ${titleOf(file)}`}
      title={mayChange ? "Change icon" : undefined}
      onClick={mayChange ? undefined : () => openFromSidebar(file)}
      className="b-icon-btn b-icon-btn-sm b-hover-btn -mr-0.5 grid place-items-center"
      data-opens-emoji
    >
      <LineIcon file={file} />
    </button>
  );
  if (!mayChange) return button;
  return (
    <Popup open={open} onOpenChange={setOpen} trigger={button}>
      {/* React passes a press in here on to the line, which would be dragged. */}
      <div data-no-drag>
        <IconChoices file={file} onClose={() => setOpen(false)} />
      </div>
    </Popup>
  );
}

/** Between two lines, where a dragged file would land. */
function DropLine({
  at,
  indent,
}: {
  at: "top" | "bottom" | null;
  indent: number;
}) {
  if (!at) return null;
  return (
    <span
      aria-hidden="true"
      className={`absolute right-1 h-0.5 rounded-full pointer-events-none ${at === "top" ? "-top-px" : "-bottom-px"}`}
      style={{ left: indent, background: "var(--b-focus)" }}
    />
  );
}
