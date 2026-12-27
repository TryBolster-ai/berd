import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { canDo, type HqFile } from "../types";
import { deleteForever, restoreFiles, starFiles, trashFiles } from "./actions";
import { openDialog } from "./dialogs";
import { FileMenuButton } from "./FileMenu";
import { NOTHING } from "./selection";
import { tellProblem } from "./tell";
import { driveActions } from "./useDrive";
import { downloadFiles } from "./zip";

/** What can be done with the selected files. Floating over the list as a capsule, as
    Bolster's bulk bar, or in place of the filters where that is asked for. */
export function SelectionBar({
  files,
  floating = false,
}: {
  files: HqFile[];
  floating?: boolean;
}) {
  const [first] = files;
  const one = files.length === 1;
  const mayAll = (role: "editor" | "owner") =>
    files.every((f) => canDo(f, role));
  const trashed = files.every((f) => f.trashed);
  const starred = files.every((f) => f.starredAt);
  return (
    <div
      role="toolbar"
      aria-label="Selected files"
      className={`flex items-center gap-0.5 min-h-9 px-1.5 min-w-0 ${floating ? "rounded-full py-1 overflow-x-auto b-no-scrollbar" : "rounded-(--b-radius)"}`}
      style={
        floating
          ? {
              background: "var(--b-white)",
              border: "1px solid var(--b-line-card)",
              boxShadow: "var(--b-shadow-lg, 0 10px 30px rgba(0,0,0,.25))",
            }
          : { background: "var(--b-selected-bg)" }
      }
    >
      <BarButton
        icon="x"
        label="Clear the selection"
        onClick={() => driveActions.select(NOTHING)}
      />
      <span
        role="status"
        className="text-sm font-medium px-1 mr-auto sm:mr-2 whitespace-nowrap"
        style={{ color: "var(--b-pitch)" }}
      >
        {files.length} selected
      </span>
      {trashed ? (
        <>
          {mayAll("editor") && (
            <BarButton
              icon="undo"
              label="Restore"
              text
              onClick={() => void restoreFiles(files)}
            />
          )}
          {mayAll("owner") && (
            <BarButton
              icon="trash"
              label="Delete forever"
              text
              onClick={() => void deleteForever(files)}
            />
          )}
        </>
      ) : (
        <>
          {one && (
            <BarButton
              icon="userPlus"
              label="Share"
              onClick={() => openDialog({ kind: "share", fileId: first.id })}
            />
          )}
          <BarButton
            icon="download"
            label="Download"
            onClick={() => void downloadFiles(files).catch(tellProblem)}
          />
          {one && mayAll("editor") && (
            <BarButton
              icon="pencil"
              label="Rename"
              inMenu
              onClick={() => driveActions.rename(first.id)}
            />
          )}
          <BarButton
            icon="star"
            label={starred ? "Remove star" : "Star"}
            inMenu
            onClick={() => void starFiles(files, !starred)}
          />
          {mayAll("editor") && (
            <>
              <BarButton
                icon="move"
                label="Move to"
                onClick={() => openDialog({ kind: "move", files })}
              />
              <BarButton
                icon="trash"
                label="Move to trash"
                onClick={() => void trashFiles(files)}
              />
            </>
          )}
          <FileMenuButton
            files={files}
            hasKeys
            onRename={(f) => driveActions.rename(f.id)}
            onPreview={() => driveActions.preview(true)}
          />
        </>
      )}
    </div>
  );
}

function BarButton({
  icon,
  label,
  text = false,
  inMenu = false,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  /** Shows the label too, where there is room and little else. */
  text?: boolean;
  /** On a phone it is only in the menu at the end, for which there would be no room
      otherwise. */
  inMenu?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`${inMenu ? "hidden sm:flex" : "flex"} items-center gap-2 p-2 rounded-(--b-radius) b-hover-btn text-sm shrink-0`}
      style={{ color: "var(--b-pitch-700)" }}
    >
      <FaIcon name={icon} className="w-4 h-4" />
      {text && label}
    </button>
  );
}
