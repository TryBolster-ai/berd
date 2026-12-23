import { useEffect, useId, useMemo, useRef, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import { type HqFile, titleOf } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { LineIcon } from "./LineIcon";
import { moveFiles } from "./moves";
import { type MoveTarget, moveTargets } from "./moveTargets";
import { nameThem } from "./names";
import { parentsOf } from "./tree";
import { tellProblem } from "./tell";

/** Chooses a folder to move files to. The keyboard stays in the search box: arrows
    go through the folders, left and right open and close them, Enter moves. */
export function MoveDialog({
  files: moving,
  onClose,
}: {
  files: HqFile[];
  onClose: () => void;
}) {
  const files = useFiles((s) => s.files);
  const listId = useId();
  const [search, setSearch] = useState("");
  const [naming, setNaming] = useState(false);
  // It opens where the files are, because they rarely go far.
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(parentsOf(files, moving[0]).map((p) => p.id)),
  );
  const [wanted, setWanted] = useState<string | null>(moving[0].parentId);
  const targets = useMemo(
    () => moveTargets(files, moving, open, search),
    [files, moving, open, search],
  );
  const found = targets.findIndex((t) => (t.folder?.id ?? null) === wanted);
  // Someone who searches means the first one that fits.
  const at = found < 0 && search ? 0 : found;
  const target: MoveTarget | undefined = targets[at];
  const chosen = target?.folder?.id ?? null;

  const toggle = (id: string, on: boolean) => {
    const next = new Set(open);
    if (on) next.add(id);
    else next.delete(id);
    setOpen(next);
  };
  const go = () => {
    if (!target?.allowed) return;
    onClose();
    void moveFiles(moving, chosen);
  };
  const addFolder = async (title: string) => {
    setNaming(false);
    if (!title.trim()) return;
    try {
      const folder = await fileActions.create({
        kind: "folder",
        title,
        parentId: chosen,
      });
      if (chosen) toggle(chosen, true);
      setWanted(folder.id);
    } catch (err) {
      tellProblem(err);
    }
  };
  const startNaming = () => {
    // Shows the tree again, where the new folder will be.
    const parents = target?.folder ? parentsOf(files, target.folder) : [];
    setOpen(new Set([...open, ...parents.map((p) => p.id)]));
    setWanted(chosen);
    setSearch("");
    setNaming(true);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step) {
      const next = targets[at + step] ?? targets[at < 0 ? 0 : at];
      setWanted(next?.folder?.id ?? null);
    } else if (e.key === "ArrowRight" && !search && target?.open === false)
      toggle(target.folder?.id ?? "", true);
    else if (e.key === "ArrowLeft" && !search && target?.open)
      toggle(target.folder?.id ?? "", false);
    else if (e.key === "Enter") go();
    else return;
    e.preventDefault();
  };

  return (
    <HqDialog
      title={`Move ${nameThem(moving)}`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="b-btn b-btn-ghost mr-auto"
            onClick={startNaming}
          >
            <FaIcon name="folderPlus" className="w-4 h-4" />
            New folder
          </button>
          <button type="button" className="b-btn b-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="b-btn b-btn-bolster max-w-56 disabled:opacity-45"
            disabled={!target?.allowed}
            onClick={go}
          >
            <span className="truncate leading-normal">
              {target?.allowed
                ? `Move to ${target.folder ? titleOf(target.folder) : "All files"}`
                : "Move"}
            </span>
          </button>
        </>
      }
    >
      <input
        type="search"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={at < 0 ? undefined : `${listId}-${at}`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Search folders"
        aria-label="Search folders"
        className="b-input w-full px-3 py-1.5"
      />
      <div
        id={listId}
        role="listbox"
        aria-label="Folders"
        className="mt-2 h-72 overflow-y-auto b-scroll"
      >
        {targets.map((t, i) => {
          const id = t.folder?.id ?? null;
          return (
            <div key={id ?? "top"}>
              <TargetRow
                id={`${listId}-${i}`}
                target={t}
                chosen={i === at}
                onChoose={() => setWanted(id)}
                onGo={go}
                onToggle={() => id && toggle(id, !t.open)}
              />
              {naming && i === at && (
                <NewFolderName
                  depth={t.depth + 1}
                  onDone={(title) => void addFolder(title)}
                />
              )}
            </div>
          );
        })}
        {targets.length === 0 && (
          <p
            className="py-10 text-center text-sm"
            style={{ color: "var(--b-pitch-500)" }}
          >
            No folder has that name.
          </p>
        )}
      </div>
    </HqDialog>
  );
}

const INDENT_PX = 18;

function TargetRow({
  id,
  target: { folder, depth, open, allowed, path },
  chosen,
  onChoose,
  onGo,
  onToggle,
}: {
  id: string;
  target: MoveTarget;
  chosen: boolean;
  onChoose: () => void;
  onGo: () => void;
  onToggle: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosen) row.current?.scrollIntoView?.({ block: "nearest" });
  }, [chosen]);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box has the keys
    // biome-ignore lint/a11y/useFocusableInteractive: the search box keeps the focus
    <div
      ref={row}
      id={id}
      role="option"
      aria-selected={chosen}
      aria-disabled={!allowed}
      onClick={onChoose}
      onDoubleClick={onGo}
      className={`flex items-center gap-2 pr-3 min-h-9 rounded-(--b-radius-control) text-sm cursor-default select-none ${chosen ? "" : "b-hover-btn"}`}
      style={{
        paddingLeft: 4 + depth * INDENT_PX,
        background: chosen ? "var(--b-selected-bg)" : undefined,
        color: allowed ? "var(--b-pitch)" : "var(--b-pitch-500)",
      }}
    >
      {open === null ? (
        <span className="w-5 shrink-0" />
      ) : (
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? "Close folder" : "Open folder"}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          className="w-5 h-6 grid place-items-center shrink-0"
          style={{ color: "var(--b-pitch-500)" }}
        >
          <FaIcon
            name="chevronRight"
            className={`w-2.5 h-2.5 transition-transform ${open ? "rotate-90" : ""}`}
          />
        </button>
      )}
      {folder ? (
        <LineIcon file={folder} />
      ) : (
        <span className="w-[18px] shrink-0 grid place-items-center">
          <FaIcon name="layers" className="w-4 h-4" />
        </span>
      )}
      <span className="truncate">{folder ? titleOf(folder) : "All files"}</span>
      {folder?.everyone === null && (
        <FaIcon
          name="lock"
          className="w-3 h-3 shrink-0"
          style={{ color: "var(--b-pitch-500)" }}
        />
      )}
      {path && (
        <span
          className="ml-auto text-xs truncate max-w-1/2"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {path}
        </span>
      )}
    </div>
  );
}

function NewFolderName({
  depth,
  onDone,
}: {
  depth: number;
  onDone: (title: string) => void;
}) {
  const [title, setTitle] = useState("");
  // Taking the field away also takes the focus from it.
  const done = useRef(false);
  const finish = (name: string) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <div className="py-1" style={{ paddingLeft: 24 + depth * INDENT_PX }}>
      <input
        // biome-ignore lint/a11y/noAutofocus: opened to type the name
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => finish(title)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(title);
          if (e.key === "Escape") {
            // The dialog itself stays open.
            e.stopPropagation();
            finish("");
          }
        }}
        placeholder="Name of the new folder"
        aria-label="Name of the new folder"
        className="b-input w-full px-2.5 py-1"
      />
    </div>
  );
}
