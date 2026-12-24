import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { canDo, type HqFile } from "../types";
import { useFiles } from "../useFiles";
import { trashFiles } from "./actions";
import { openDialog } from "./dialogs";
import { useDrag } from "./drag";
import { useFileDrops } from "./fileDrops";
import { moveFiles } from "./moves";
import { setFoldersOpen, useOpenFolders } from "./openFolders";
import { openFromSidebar, ROW_PX, SidebarFile } from "./SidebarFile";
import { listedIn, parentsOf, shownIn, treeRows } from "./tree";
import { useOuterRows } from "./useOuterRows";

/** Files rest over a closed folder this long before it opens. */
const OPENS_AFTER_MS = 600;

/** Folders and documents as a tree, in the order people gave them. The order is the
    company's: moving something moves it for everyone. */
export function SidebarTree() {
  const files = useFiles((s) => s.files);
  const open = useOpenFolders();
  const rows = useMemo(() => treeRows(files, open), [files, open]);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const { height, lines, show } = useOuterRows(list, rows.length, ROW_PX);
  const [cursor, setCursor] = useState<string | null>(null);
  const drops = useFileDrops(null);
  useShowActive();
  useOpenOnHover();

  const at = rows.findIndex((r) => r.file.id === cursor);
  const goTo = (index: number) => {
    const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
    if (!next) return;
    setCursor(next.file.id);
    show(rows.indexOf(next));
  };
  /** One place up or down among those beside it. */
  const reorder = (file: HqFile, by: 1 | -1) => {
    const parentId = shownIn(files, file.id);
    const beside = rows
      .map((r) => r.file)
      .filter((f) => shownIn(files, f.id) === parentId);
    const now = beside.indexOf(file);
    if (by < 0 && now > 0) void moveFiles([file], parentId, beside[now - 1].id);
    if (by > 0 && now < beside.length - 1)
      void moveFiles([file], parentId, beside[now + 2]?.id ?? null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey) return;
    const row = rows[at];
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key] as 1 | -1 | undefined;
    if (step && e.altKey) {
      if (row && canDo(row.file, "editor")) reorder(row.file, step);
    } else if (step) goTo(at + step);
    else if (e.key === "Home") goTo(0);
    else if (e.key === "End") goTo(rows.length - 1);
    else if (!row) return;
    else if (e.key === "ArrowRight") {
      if (row.open === false) setFoldersOpen([row.file.id], true);
      else if (row.open) goTo(at + 1);
    } else if (e.key === "ArrowLeft") {
      if (row.open) setFoldersOpen([row.file.id], false);
      else {
        const parentId = shownIn(files, row.file.id);
        goTo(rows.findIndex((r) => r.file.id === parentId));
      }
    } else if (e.key === "Enter" || e.key === " ") openFromSidebar(row.file);
    else if (e.key === "F2" && canDo(row.file, "editor"))
      openDialog({ kind: "rename", fileId: row.file.id });
    else if (e.key === "Delete" || e.key === "Backspace")
      void trashFiles([row.file]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={list}
      role="tree"
      aria-label="Folders and documents"
      tabIndex={rows.length ? 0 : -1}
      aria-activedescendant={at < 0 ? undefined : `${listId}-${at}`}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        if (e.target === e.currentTarget && at < 0) goTo(0);
      }}
      onBlur={() => setCursor(null)}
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
              id={`${listId}-${index}`}
              file={file}
              depth={depth}
              open={isOpen}
              current={index === at}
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
function useShowActive() {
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

function useOpenOnHover() {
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
