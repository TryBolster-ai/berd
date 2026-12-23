import { useState } from "react";
import { EmojiPicker } from "../../chat/EmojiPicker";
import { FileIcon } from "../FileIcon";
import { canDo, type HqFile, titleOf } from "../types";
import { fileActions } from "../useFiles";
import { renameFile } from "./actions";
import { tellProblem } from "./tell";

/** The open folder's icon and name, both changed where they stand. */
export function FolderTitle({ file }: { file: HqFile }) {
  const mayEdit = canDo(file, "editor") && !file.trashed;
  return (
    <span className="flex items-center gap-1 min-w-0">
      <FolderIcon file={file} mayEdit={mayEdit} />
      {mayEdit ? (
        <NameField key={file.title} file={file} />
      ) : (
        <h1 className="b-h text-xl truncate px-1">{titleOf(file)}</h1>
      )}
    </span>
  );
}

function NameField({ file }: { file: HqFile }) {
  const [name, setName] = useState(file.title);
  return (
    <h1 className="min-w-0">
      <input
        value={name}
        aria-label="Name of this folder"
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          if (!name.trim()) setName(file.title);
          void renameFile(file, name);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setName(file.title);
        }}
        className="b-h text-xl bg-transparent outline-none min-w-0 max-w-full truncate rounded-(--b-radius-control) px-1 field-sizing-content focus:[box-shadow:inset_0_0_0_1.5px_var(--b-focus)]"
      />
    </h1>
  );
}

function FolderIcon({ file, mayEdit }: { file: HqFile; mayEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const icon = <FileIcon file={file} className="w-5 h-5 text-lg" />;
  if (!mayEdit) return <span className="px-1.5">{icon}</span>;
  const set = (char: string | null) => {
    setOpen(false);
    void fileActions.update(file.id, { icon: char }).catch(tellProblem);
  };
  return (
    <span className="relative shrink-0">
      <button
        type="button"
        data-opens-emoji
        aria-label="Change the icon"
        title="Change the icon"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="p-1.5 rounded-(--b-radius) b-hover-btn grid place-items-center"
      >
        {icon}
      </button>
      {open && (
        <div className="absolute top-full left-0 z-30 pt-1 w-80 max-w-[80vw]">
          <EmojiPicker onPick={set} onClose={() => setOpen(false)} />
          {file.icon && (
            <button
              type="button"
              data-opens-emoji
              onClick={() => set(null)}
              className="b-btn b-btn-secondary w-full mt-1"
            >
              Remove the icon
            </button>
          )}
        </div>
      )}
    </span>
  );
}
