import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { FaIcon } from "../../../../../components/FaIcon";
import { ListPicker } from "../../../../database/ui/ListPicker";
import { titleOf } from "../../../../types";
import { isListed } from "../../../../drive/tree";
import { FileIcon } from "../../../../FileIcon";
import { Popup } from "../../../../ui/Menu";
import { useFiles } from "../../../../useFiles";
import { whereIs } from "../inline/common/files";
import { useGoOn } from "./goOn";

/** Asks which database to show here. It opens by itself for whoever just made it. */
export function PickDatabase({
  editor,
  pageId,
  blockId,
  onPick,
}: {
  editor: Editor;
  blockId: string;
  onPick: (id: string) => void;
  pageId: string;
}) {
  const files = useFiles((s) => s.files);
  const [open, setOpen] = useState(false);
  useGoOn(editor, blockId, () => setOpen(true));
  const items = Object.values(files)
    .filter((f) => f.kind === "database" && isListed(files, f, pageId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((file) => ({
      id: file.id,
      text: titleOf(file),
      look: (
        <span className="flex min-w-0 items-center gap-2">
          <FileIcon file={file} className="h-4 w-4 shrink-0" />
          <span className="truncate">{titleOf(file)}</span>
          <span className="b-db-quiet truncate text-xs">{whereIs(file)}</span>
        </span>
      ),
    }));
  return (
    <Popup
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button type="button" className="b-db-pick-one">
          <FaIcon name="database" className="h-4 w-4" />
          Choose a database to show here
        </button>
      }
    >
      <div className="w-80 max-w-[calc(100vw-2rem)]">
        <ListPicker
          items={items}
          label="Databases"
          placeholder="Find a database"
          empty={items.length ? "Nothing by that name" : "No databases yet"}
          onPick={(id) => {
            setOpen(false);
            onPick(id);
          }}
        />
      </div>
    </Popup>
  );
}
