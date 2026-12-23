import { useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import { tellProblem } from "../../drive/tell";
import { isListed } from "../../drive/tree";
import { FileIcon } from "../../FileIcon";
import { titleOf } from "../../types";
import { fileActions, useFile, useFiles } from "../../useFiles";
import type { Values } from "../model";
import { realId } from "../store/ids";
import { settled } from "../store/queue";
import { rowNow } from "../store/snapshot";
import { ListPicker } from "../ui/ListPicker";
import type { CellEditorProps } from "./types";

/** Files of a row: from this computer, or some that are in HQ already. One from the
    computer is kept in the row's page, so it goes where the row goes. */
export function FilesEditor({
  databaseId,
  column,
  row,
  value,
  onSave,
  onClose,
}: CellEditorProps) {
  const ids = (value ?? []) as string[];
  const [adding, setAdding] = useState(0);
  const [isPicking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const set = (next: string[]) => onSave(next.length ? next : null);

  const upload = async (list: File[]) => {
    setAdding(list.length);
    // A row that was made a moment ago has to exist before something can be in it.
    await settled(databaseId);
    const made: string[] = [];
    for (const file of list)
      try {
        const kept = await fileApi.upload(file, {
          name: file.name,
          parentId: realId(row.id),
          inPage: "1",
        });
        fileActions.put(kept);
        made.push(kept.id);
      } catch (err) {
        tellProblem(err);
      }
    setAdding(0);
    // Someone may have added others while these were on their way.
    const values = rowNow(databaseId, row.id)?.props?.values as
      | Values
      | undefined;
    const now = (values?.[column.id] ?? []) as string[];
    if (made.length) set([...now, ...made]);
  };

  if (isPicking)
    return (
      <FilePicker
        rowId={row.id}
        chosen={ids}
        onPick={(id) =>
          set(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id])
        }
        onTab={() => setPicking(false)}
      />
    );
  return (
    <div className="w-72 p-1">
      {ids.map((id) => (
        <FileLine
          key={id}
          id={id}
          onRemove={() => set(ids.filter((i) => i !== id))}
        />
      ))}
      {adding > 0 && (
        <p
          role="status"
          className="b-db-quiet flex items-center gap-2 px-2.5 py-1.5"
        >
          <FaIcon name="refresh" spin className="h-3.5 w-3.5" />
          Adding {adding === 1 ? "a file" : `${adding} files`}
        </p>
      )}
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = "";
          if (list.length) void upload(list);
        }}
      />
      <button
        type="button"
        // biome-ignore lint/a11y/noAutofocus: opened to add a file
        autoFocus
        className="b-db-line w-full"
        onClick={() => input.current?.click()}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          if (!e.shiftKey) return;
          e.preventDefault();
          onClose("left");
        }}
      >
        <FaIcon name="upload" className="h-3.5 w-3.5" />
        Add from this computer
      </button>
      <button
        type="button"
        className="b-db-line w-full"
        onClick={() => setPicking(true)}
      >
        <FaIcon name="folder" className="h-3.5 w-3.5" />
        Choose from Files
      </button>
    </div>
  );
}

function FileLine({ id, onRemove }: { id: string; onRemove: () => void }) {
  const file = useFile(id);
  const openFile = useBolsterHqStore((s) => s.openFile);
  if (!file) return null;
  return (
    <div className="flex items-center">
      <button
        type="button"
        className="b-db-line min-w-0 flex-1"
        onClick={() => openFile(id)}
      >
        <FileIcon file={file} />
        <span className="truncate">{titleOf(file)}</span>
      </button>
      <button
        type="button"
        className="b-tool"
        aria-label={`Take out ${titleOf(file)}`}
        onClick={onRemove}
      >
        <FaIcon name="x" className="h-3 w-3" />
      </button>
    </div>
  );
}

function FilePicker({
  rowId,
  chosen,
  onPick,
  onTab,
}: {
  rowId: string;
  chosen: string[];
  onPick: (id: string) => void;
  onTab: () => void;
}) {
  const files = useFiles((s) => s.files);
  const items = Object.values(files)
    .filter((f) => f.kind !== "folder" && isListed(files, f, rowId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((f) => ({
      id: f.id,
      text: titleOf(f),
      look: (
        <>
          <FileIcon file={f} />
          <span className="truncate">{titleOf(f)}</span>
        </>
      ),
    }));
  return (
    <div className="w-72">
      <ListPicker
        label="Files"
        placeholder="Find a file"
        items={items}
        chosen={chosen}
        onPick={onPick}
        onTab={onTab}
      />
    </div>
  );
}
