import { FaIcon } from "../../components/FaIcon";
import { FileIcon } from "../FileIcon";
import { useFiles } from "../useFiles";
import { filesInFolder } from "./places";
import { FileMenuButton } from "./FileMenu";
import { FileName, Marked } from "./FileName";
import { kindName, When } from "./fileFacts";
import { paperLines } from "./paper";
import { only } from "./selection";
import { useThumb } from "./thumbs";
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
        <Look file={file} />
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
          <FaIcon
            name="star"
            className="absolute top-2 right-2 w-3.5 h-3.5"
            style={{ color: "var(--b-orange)" }}
          />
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

function Look({ file }: { file: HqFile }) {
  const thumb = useThumb(file);
  if (file.kind === "folder") return <Contents folder={file} />;
  if (thumb && "image" in thumb)
    return (
      <img
        src={thumb.image}
        alt=""
        draggable={false}
        className="absolute inset-0 w-full h-full object-cover"
      />
    );
  if (thumb && "text" in thumb && file.kind === "page")
    return <Paper markdown={thumb.text} />;
  if (thumb && "text" in thumb)
    return (
      <div
        aria-hidden="true"
        className="absolute inset-0 px-3.5 pt-3 text-[8px] leading-[1.6] whitespace-pre overflow-hidden"
        style={{
          background: "var(--b-white)",
          color: "var(--b-pitch-600)",
          fontFamily: "var(--b-font-mono)",
        }}
      >
        {thumb.text}
      </div>
    );
  return <FileIcon file={file} className="w-9 h-9 text-4xl" />;
}

function Paper({ markdown }: { markdown: string }) {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 px-3.5 pt-3 space-y-1 text-[8px] leading-[1.5] overflow-hidden"
      style={{ background: "var(--b-white)", color: "var(--b-pitch-600)" }}
    >
      {paperLines(markdown).map(({ text, look }, i) => (
        <p
          // biome-ignore lint/suspicious/noArrayIndexKey: lines have nothing else
          key={i}
          className={
            look === "heading"
              ? "b-h text-[10px]"
              : look === "item"
                ? "pl-1.5"
                : ""
          }
          style={look === "heading" ? { color: "var(--b-pitch)" } : undefined}
        >
          {text}
        </p>
      ))}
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
