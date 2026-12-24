import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  IconDialog,
  ImportDialog,
  MoveDialog,
  RenameDialog,
  ShareDialog,
  TemplatesDialog,
} from "../later";
import { useFiles } from "../useFiles";
import { AskDialog } from "./AskDialog";
import { DragBadge } from "./DragBadge";
import { closeDialog, useFileDialog } from "./dialogs";
import { useIgnoreStrayDrops } from "./fileDrops";
import { UploadPanel } from "./UploadPanel";

let shownBy: object | null = null;
const waiting = new Set<() => void>();

/** True for only one of the parts that ask, so nothing shows twice. When that one
    goes, another takes over. */
function useIsTheOne() {
  const [me] = useState(() => ({}));
  const [isIt, setIsIt] = useState(false);
  useEffect(() => {
    const claim = () => {
      shownBy ??= me;
      setIsIt(shownBy === me);
    };
    waiting.add(claim);
    claim();
    return () => {
      waiting.delete(claim);
      if (shownBy !== me) return;
      shownBy = null;
      for (const next of waiting) next();
    };
  }, [me]);
  return isIt;
}

/**
 * What lies over the screen for files: dialogs, uploads and what is being dragged.
 *
 * Every part of HQ from which files can be changed includes it, because the list,
 * the sidebar and an open file each show without the others.
 */
export function FilesLayer() {
  return useIsTheOne() ? <Layer /> : null;
}

function Layer() {
  const root = document.querySelector(".bolster-hq-root");
  const dialog = useFileDialog((s) => s.dialog);
  const files = useFiles((s) => s.files);
  useIgnoreStrayDrops();
  if (!root) return null;
  const file = dialog && "fileId" in dialog ? files[dialog.fileId] : null;
  return createPortal(
    <>
      <UploadPanel />
      <DragBadge />
      {dialog?.kind === "ask" && (
        <AskDialog
          question={dialog.question}
          onAnswer={(id) => {
            closeDialog();
            dialog.answer(id);
          }}
        />
      )}
      {dialog?.kind === "move" && (
        <MoveDialog files={dialog.files} onClose={closeDialog} />
      )}
      {dialog?.kind === "import" && (
        <ImportDialog parentId={dialog.parentId} onClose={closeDialog} />
      )}
      {dialog?.kind === "templates" && (
        <TemplatesDialog dialog={dialog} onClose={closeDialog} />
      )}
      {dialog?.kind === "rename" && file && (
        <RenameDialog file={file} onClose={closeDialog} />
      )}
      {dialog?.kind === "icon" && file && (
        <IconDialog file={file} onClose={closeDialog} />
      )}
      {dialog?.kind === "share" && file && (
        <ShareDialog file={file} onClose={closeDialog} />
      )}
    </>,
    root,
  );
}
