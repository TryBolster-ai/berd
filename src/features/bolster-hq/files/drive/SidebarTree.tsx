import { useEffect, useMemo, useRef } from "react";
import { useTreeKeys } from "../../lib/useTreeKeys";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { canDo } from "../types";
import { useFiles } from "../useFiles";
import { trashFiles } from "./actions";
import { openDialog } from "./dialogs";
import { useDrag } from "./drag";
import { useFileDrops } from "./fileDrops";
import { moveFileBy } from "./moves";
import { setFoldersOpen, useOpenFolders } from "./openFolders";
import { openFromSidebar, ROW_PX, SidebarFile } from "./SidebarFile";
import { listedIn, parentsOf, treeRows } from "./tree";
import { useOuterRows } from "./useOuterRows";

/** Files rest over a closed folder this long before it opens. */
const OPENS_AFTER_MS = 600;

/** The files as a tree, in the order people gave them. The order is the
    company's: moving something moves it for everyone. */
export function SidebarTree() {
  const files = useFiles((s) => s.files);
  const open = useOpenFolders();
  const rows = useMemo(() => treeRows(files, open), [files, open]);
  const list = useRef<HTMLDivElement>(null);
  const { height, lines, show } = useOuterRows(list, rows.length, ROW_PX);
  const drops = useFileDrops(null);
  useShowActive();
  useOpenOnHover();

  const keys = useTreeKeys(rows, (r) => r.file.id, show, {
    open: ({ file }) => openFromSidebar(file),
    toggle: ({ file }, on) => setFoldersOpen([file.id], on),
    reorder: ({ file }, by) => {
      void moveFileBy(file, by);
    },
    rename: ({ file }) => {
      if (canDo(file, "editor"))
        openDialog({ kind: "rename", fileId: file.id });
    },
    remove: ({ file }) => void trashFiles([file]),
  });

  return (
    <div
      ref={list}
      role="tree"
      aria-label="Files"
      {...keys.tree}
      {...drops.handlers}
      className="relative outline-none [box-shadow:none]"
      style={{ height }}
    >
      {lines.map(({ index, top }) => {
        const { file, depth, open: isOpen } = rows[index];
        return (
          <div
            key={file.id}
            className="absolute inset-x-0 top-0"
            style={{ transform: `translateY(${top}px)` }}
          >
            <SidebarFile
              id={keys.lineId(index)}
              file={file}
              depth={depth}
              open={isOpen}
              current={index === keys.at}
              inTree
            />
          </div>
        );
      })}
    </div>
  );
}

/** Opens what the open file is in, once each time another one opens. It can be
    closed again after that. */
export function useShowActive() {
  const activeId = useBolsterHqStore((s) =>
    s.view === "file" ? s.activeFileId : null,
  );
  const known = useFiles((s) => Boolean(activeId && s.files[activeId]));
  useEffect(() => {
    if (!activeId || !known) return;
    const { files } = useFiles.getState();
    // What holds nothing that shows here has no arrow, and none is opened.
    const parents = parentsOf(files, files[activeId]).filter(
      (p) => listedIn(files, p.id).length > 0,
    );
    setFoldersOpen(
      parents.map((p) => p.id),
      true,
    );
  }, [activeId, known]);
}

/** Opens a closed folder that files are held over. */
export function useOpenOnHover() {
  const over = useDrag((s) =>
    s.over?.kind === "into" && !s.over.inDrive ? s.over.id : null,
  );
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(
      () => setFoldersOpen([over], true),
      OPENS_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [over]);
}
