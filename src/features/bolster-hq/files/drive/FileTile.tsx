import { FaIcon } from "../../components/FaIcon";
import { FileIcon } from "../FileIcon";
import { PreviewLook } from "../previews/PreviewLook";
import { useFiles } from "../useFiles";
import { filesInFolder } from "./places";
import { FileMenuButton } from "./FileMenu";
import { FileName, Marked } from "./FileName";
import { kindName, When } from "./fileFacts";
import { only } from "./selection";
import { driveActions } from "./useDrive";
import type { ItemProps } from "./useItem";
import type { HqFile } from "../types";

/** One file in the grid, with a look at what is in it. */
export function FileTile({
  file,
  size,
  selected,
  look,
  moment,
  snippet,
  words,
  attributes,
}: ItemProps) {
  return (
    <div
      {...attributes}
      data-grab
      role="option"
      tabIndex={-1}
      className="group h-full flex flex-col rounded-(--b-radius-card) overflow-hidden text-sm cursor-default select-none"
      style={{
        border: "1px solid var(--b-line-card)",
        background: "var(--b-white)",
        ...look,
      }}
    >
      <div
        className="relative flex-1 min-h-0 grid place-items-center overflow-hidden"
        style={{
          background: selected ? undefined : "var(--b-cement-50)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        {file.kind === "folder" ? (
          <Contents folder={file} />
        ) : (
          <PreviewLook file={file} />
        )}
        <span
          className={`absolute bottom-1.5 right-1.5 rounded-(--b-radius) b-card pointer-fine:opacity-0 group-hover:opacity-100 focus-within:opacity-100 ${selected ? "pointer-fine:opacity-100" : ""}`}
        >
          <FileMenuButton
            files={[file]}
            hasKeys
            small
            onRename={(f) => driveActions.rename(f.id)}
            onPreview={() => {
              driveActions.select(only(file.id));
              driveActions.preview(true);
            }}
          />
        </span>
        {file.starredAt && (
          // On a ground of its own, or it would be lost on a photo.
          <span className="absolute top-1.5 right-1.5 w-6 h-6 grid place-items-center rounded-full b-card">
            <FaIcon
              name="star"
              className="w-3 h-3"
              style={{ color: "var(--b-orange)" }}
            />
          </span>
        )}
      </div>
      <div className="h-[58px] shrink-0 px-3 py-2">
        <div className="flex items-center gap-2 font-medium leading-5">
          <FileIcon file={file} />
          <FileName file={file} words={words} />
        </div>
        <div
          className="text-xs truncate mt-0.5"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {snippet && words ? (
            <Marked text={snippet} words={words} />
          ) : file.kind === "folder" ? (
            size
          ) : (
            <>
              {kindName(file)} · <When file={file} moment={moment} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const MOST_ICONS = 3;

/** What kinds of files are in a folder, so that one with pictures looks different
    from one with spreadsheets. */
function Contents({ folder }: { folder: HqFile }) {
  const files = useFiles((s) => s.files);
  const inside = filesInFolder(files, folder);
  return (
    <span className="relative">
      <FileIcon file={folder} className="w-10 h-10 text-4xl" />
      {!folder.icon && inside.length > 0 && (
        <span className="absolute -bottom-2 -right-3 flex gap-0.5 p-1 rounded-(--b-radius-control) b-card">
          {inside.slice(0, MOST_ICONS).map((f) => (
            <FileIcon key={f.id} file={f} className="w-3 h-3 text-xs" />
          ))}
        </span>
      )}
    </span>
  );
}
