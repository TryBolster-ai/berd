import { tellProblem } from "../../../../drive/tell";
import { FileIcon } from "../../../../FileIcon";
import { canDo, type HqFile, titleOf } from "../../../../types";
import { fileActions } from "../../../../useFiles";

/** In place of a database that someone put in the trash. Its rows are not shown,
    because nothing written in them would be saved. */
export function InTrash({
  file,
  readOnly,
}: {
  file: HqFile;
  readOnly: boolean;
}) {
  return (
    <div className="b-db-gone">
      <FileIcon file={file} className="h-4 w-4 shrink-0" />
      <span className="truncate">{titleOf(file)}</span>
      <span className="shrink-0 text-xs">In the trash</span>
      {!readOnly && canDo(file, "editor") && (
        <button
          type="button"
          className="b-db-restore"
          onClick={() => void fileActions.untrash(file.id).catch(tellProblem)}
        >
          Restore
        </button>
      )}
    </div>
  );
}
