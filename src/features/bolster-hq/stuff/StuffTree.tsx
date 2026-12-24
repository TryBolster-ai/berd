import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaIcon } from "../components/FaIcon";
import { trashFiles } from "../files/drive/actions";
import { openDialog as openFileDialog } from "../files/drive/dialogs";
import { DragLabel } from "../files/drive/DragBadge";
import { isOver, useDrag } from "../files/drive/drag";
import { useFileDrops } from "../files/drive/fileDrops";
import { fileEntries } from "../files/drive/fileEntries";
import { moveFileBy } from "../files/drive/moves";
import { useOpenFolders } from "../files/drive/openFolders";
import {
  openFromSidebar,
  ROW_PX,
  SidebarFile,
} from "../files/drive/SidebarFile";
import { useOpenOnHover, useShowActive } from "../files/drive/SidebarTree";
import { useHeldMenu } from "../files/drive/touch";
import { parentsOf } from "../files/drive/tree";
import { useOuterRows } from "../files/drive/useOuterRows";
import { holdsFiles } from "../files/kinds";
import { canDo, type HqFile } from "../files/types";
import { RightClickMenu } from "../files/ui/Menu";
import { useFiles } from "../files/useFiles";
import { useTreeKeys } from "../lib/useTreeKeys";
import { type StuffSpot, useStuffDrag } from "./drag";
import { deleteFolder, placeEntries, type StuffMenu } from "./menus";
import { StuffRow } from "./StuffRow";
import {
  canGoBack,
  containersOf,
  FILES,
  fileThingId,
  isFolder,
  movesBy,
  type StuffRow as Row,
  stuffRows,
  type StuffTree as Tree,
} from "./tree";
import { useArranging } from "./useArranging";
import { isOpenIn, setOpen, stuffActions } from "./useStuff";
import { type ShownThing, useOpenThings } from "./useThings";

/** The lines of "Stuff". The keyboard, the menus and dragging work as they do for the
    files in the sidebar, which are lines of it too. */
export function StuffTree(menu: StuffMenu & { tree: Tree<ShownThing> }) {
  const { tree, title, mayArrange, openDialog } = menu;
  const files = useFiles((s) => s.files);
  const kept = useOpenFolders();
  const isOpen = useMemo(() => isOpenIn(kept), [kept]);
  const rows = stuffRows(tree, files, isOpen);
  const list = useRef<HTMLDivElement>(null);
  const { height, lines, show } = useOuterRows(list, rows.length, ROW_PX);
  const { drag, land, reorderChannel } = useArranging(tree, mayArrange);
  const over = useStuffDrag((s) => s.over);
  const held = useStuffDrag((s) => s.thing);
  const drops = useFileDrops(null);
  /** Files let go on Files go to its top, as on "All files". */
  const overFiles = useDrag((s) => isOver(s.over, null));
  const openNow = useOpenThings();
  const activeId = openNow.find((id) => rows.some((r) => r.id === id));
  useShowActive();
  // A tab of a channel is only something here when it is a list.
  useShowThing(
    openNow.find((id) => id.startsWith("file:") || tree.parentOf.has(id)),
    tree,
  );
  useOpenOnHover();

  const toggle = ({ id, file }: Row, open: boolean) =>
    setOpen(file ? file.id : id, open);
  const openRow = (row: Row<ShownThing>) => {
    if (row.file) return openFromSidebar(row.file);
    // One that only holds other things has nothing else to show.
    if (!row.thing?.open) return row.open !== null && toggle(row, !row.open);
    if (row.open === false) toggle(row, true);
    row.thing.open();
  };

  const keys = useTreeKeys(rows, (r) => r.key, show, {
    open: openRow,
    toggle,
    reorder: (row, by) => {
      // In Files the order is that of Files.
      if (row.file && row.position === null)
        return void moveFileBy(
          row.file,
          by,
          (f) => row.nested || !tree.places.has(fileThingId(f)),
        );
      if (!mayArrange) return;
      const moves = movesBy(tree, row.id, by);
      if (moves) void stuffActions.put(moves);
      else if (row.position === null && row.id.startsWith("channel:"))
        reorderChannel(row.id, by);
    },
    rename: ({ id, title: name, file }) => {
      if (file) {
        if (canDo(file, "editor"))
          openFileDialog({ kind: "rename", fileId: file.id });
      } else if (mayArrange && isFolder(id))
        openDialog({ kind: "rename", id, title: name });
    },
    remove: ({ id, title: name, file }) => {
      if (file) void trashFiles([file]);
      else if (!mayArrange) return;
      else if (isFolder(id)) void deleteFolder(tree, id, name);
      else if (canGoBack(tree, id)) void stuffActions.remove(id);
    },
  });

  /** The line that was right-clicked. */
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const holding = useHeldMenu();
  const aim = (e: React.MouseEvent) => {
    const line = (e.target as Element).closest<HTMLElement>("[data-line]");
    setMenuFor(line?.dataset.line ?? null);
    const row = rows.find((r) => r.key === line?.dataset.line);
    if (!row || (!row.file && !mayArrange)) e.preventDefault();
  };
  const chosen = rows.find((r) => r.key === menuFor);
  const more = (file: HqFile) =>
    placeEntries({ id: fileThingId(file), title: file.title }, menu);

  return (
    <RightClickMenu
      entries={
        chosen?.file
          ? fileEntries([chosen.file], {
              addInside: holdsFiles(chosen.file),
              more: more(chosen.file),
            })
          : chosen
            ? placeEntries(chosen, menu)
            : []
      }
      onOpen={holding.onOpen}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the menu is also behind a button on each line */}
      <div
        {...holding.handlers}
        // An iPhone says nothing more before the menu opens.
        onPointerDown={(e) => {
          if (e.pointerType === "touch") aim(e);
        }}
        onContextMenu={aim}
      >
        <div
          ref={list}
          role="tree"
          aria-label={title}
          {...keys.tree}
          {...drops.handlers}
          className="relative outline-none [box-shadow:none]"
          style={{ height }}
        >
          {lines.map(({ index, top }) => {
            const row = rows[index];
            const isFiles = row.id === FILES;
            const at =
              isFiles && overFiles
                ? "into"
                : over?.id === row.id && !row.nested
                  ? over.kind
                  : null;
            const shared = {
              id: keys.lineId(index),
              current: index === keys.at,
            };
            return (
              <div
                key={row.key}
                data-line={row.key}
                data-stuff={row.nested ? undefined : row.id}
                data-stuff-in={row.inside ?? ""}
                data-stuff-order={row.position === null ? undefined : ""}
                data-drop-into={isFiles ? "" : undefined}
                className="absolute inset-x-0 top-0"
                style={{ transform: `translateY(${top}px)` }}
              >
                {row.file ? (
                  <SidebarFile
                    {...shared}
                    file={row.file}
                    depth={row.depth}
                    open={row.open}
                    inTree
                    // Beside one that was put here is not beside it in Files.
                    inOrder={row.position === null}
                    more={more}
                    leave={
                      mayArrange && row.position !== null
                        ? () => stuffActions.takeOut(row.id)
                        : undefined
                    }
                  />
                ) : (
                  <StuffRow
                    {...shared}
                    row={row}
                    active={row.id === activeId}
                    dragged={held?.id === row.id}
                    over={at}
                    unread={row.open === false ? unreadIn(tree, row.id) : 0}
                    entries={placeEntries(row, menu)}
                    onToggle={() => toggle(row, !row.open)}
                    onOpen={() => openRow(row)}
                    onPointerDown={(e) => {
                      if (mayArrange) drag(e, row, land);
                    }}
                  />
                )}
                <DropLine at={at} depth={row.depth} />
              </div>
            );
          })}
        </div>
        {held && <Badge title={title} tree={tree} />}
      </div>
    </RightClickMenu>
  );
}

/** New messages in a closed folder, which nobody would know of otherwise. */
const unreadIn = (tree: Tree<ShownThing>, id: string): number =>
  (tree.inside.get(id) ?? []).reduce(
    (sum, e) => sum + (e.thing?.unread ?? 0) + unreadIn(tree, e.id),
    0,
  );

/** Opens the folders around what someone went to, once each time. Not the sections,
    which stay closed for who closed them, as without Stuff. */
function useShowThing(id: string | undefined, tree: Tree) {
  const files = useFiles((s) => s.files);
  const file = id?.startsWith("file:") ? files[id.slice(5)] : undefined;
  // A file can be in a folder of Files that is in a folder here.
  const shown = file
    ? [file, ...parentsOf(files, file).reverse()]
        .map(fileThingId)
        .find((i) => tree.places.has(i))
    : id;
  const folders = shown
    ? containersOf(tree, shown).filter(isFolder).join(" ")
    : "";
  const done = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (done.current === id || !folders) return;
    done.current = id;
    for (const folder of folders.split(" ")) setOpen(folder, true);
  }, [id, folders]);
}

function Badge({ tree, title }: { tree: Tree<ShownThing>; title: string }) {
  const { thing, point, over } = useStuffDrag();
  const root = document.querySelector(".bolster-hq-root");
  if (!thing || !root) return null;
  const into = over?.kind === "into" ? over.id : null;
  return createPortal(
    <DragLabel
      point={point}
      icon={
        tree.things.get(thing.id)?.icon ?? (
          <FaIcon name="folder" className="w-4 h-4" />
        )
      }
      title={thing.title}
      target={
        into &&
        (tree.places.get(into)?.title || tree.things.get(into)?.title || title)
      }
    />,
    root,
  );
}

/** Between two lines, where it would land. */
function DropLine({
  at,
  depth,
}: {
  at: StuffSpot["kind"] | null;
  depth: number;
}) {
  if (at !== "before" && at !== "after") return null;
  return (
    <span
      aria-hidden="true"
      className={`absolute right-1 h-0.5 rounded-full pointer-events-none ${at === "before" ? "-top-px" : "-bottom-px"}`}
      style={{ left: 24 + depth * 14, background: "var(--b-focus)" }}
    />
  );
}
