import type { Editor } from "@tiptap/core";
import { useRef, useState } from "react";
import { FaIcon } from "../../../../../components/FaIcon";
import { databaseActions } from "../../../../database/store/actions";
import { FileIcon } from "../../../../FileIcon";
import { canDo, titleOf } from "../../../../types";
import { useFile } from "../../../../useFiles";
import { openHqFile } from "../inline/common/files";
import type { OpenPage } from "../types";
import { useGoOn } from "./goOn";

/** The name above a database in a page. It can be written right there, and the button
    beside it opens the database by itself. */
export function BlockName({
  editor,
  blockId,
  id,
  isLinked,
  page,
}: {
  editor: Editor;
  blockId: string;
  id: string;
  isLinked: boolean;
  page: OpenPage;
}) {
  const file = useFile(id);
  const [typed, setTyped] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useGoOn(editor, blockId, () => field.current?.focus());
  if (!file) return null;
  // One that lives elsewhere is renamed there, so that nobody does it by accident.
  const canRename = !page.readOnly && !isLinked && canDo(file, "editor");
  const save = () => {
    if (typed !== null && typed.trim() !== file.title)
      void databaseActions.rename(id, { title: typed.trim() });
    setTyped(null);
  };
  return (
    <div className="b-db-block-name">
      {(file.icon || isLinked) && (
        <FileIcon file={file} className="h-4.5 w-4.5" />
      )}
      {canRename ? (
        <input
          ref={field}
          aria-label="Name of the database"
          placeholder="Name this database"
          value={typed ?? file.title}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              setTyped(null);
            }
          }}
        />
      ) : (
        <span className="truncate">{titleOf(file)}</span>
      )}
      <button
        type="button"
        className="b-tool"
        aria-label={`Open ${titleOf(file)}`}
        title="Open by itself"
        onClick={() => openHqFile(id)}
      >
        <FaIcon
          name={isLinked ? "external" : "expand"}
          className="h-3.5 w-3.5"
        />
      </button>
    </div>
  );
}
