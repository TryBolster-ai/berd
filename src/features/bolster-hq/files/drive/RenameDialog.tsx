import { useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import type { HqFile } from "../types";
import { renameFile } from "./actions";

/** For places where the name is not on the screen to change it there. */
export function RenameDialog({
  file,
  onClose,
}: {
  file: HqFile;
  onClose: () => void;
}) {
  const [name, setName] = useState(file.title);
  return (
    <HqDialog title="Rename" onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
          void renameFile(file, name);
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          aria-label="New name"
          className="b-input flex-1 min-w-0 px-3 py-1.5"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="b-btn b-btn-bolster disabled:opacity-45"
        >
          Rename
        </button>
      </form>
    </HqDialog>
  );
}
