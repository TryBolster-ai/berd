import type { FaIconName } from "../../components/FaIcon";
import { peekActions } from "../database/peek/usePeek";
import { canDo, type HqFile } from "../types";
import { type FilePanel, openFileActions, useOpenFile } from "./useOpenFile";

const PANELS: { id: FilePanel; icon: FaIconName; label: string }[] = [
  { id: "comments", icon: "message", label: "Comments" },
  { id: "history", icon: "history", label: "History" },
  { id: "agent", icon: "sparkles", label: "Ask an agent" },
];

export interface PanelButton {
  id: FilePanel;
  icon: FaIconName;
  label: string;
  /** Its panel is there, about this file. */
  isOn: boolean;
  toggle: () => void;
}

/** With something selected in the file, the button is for a comment on that, in every
    kind of file. In pages, PDFs and text it was about the whole file, and what they had
    selected was forgotten. */
function commentOnSelected(file: HqFile) {
  const { editor, version } = useOpenFile.getState();
  if (version || file.trashed || !canDo(file, "commenter")) return false;
  if (editor.comment) return editor.comment();
  const selected = editor.selection?.();
  if (selected) openFileActions.startComment(selected);
  return Boolean(selected);
}

/**
 * The panels that a file has, for the buttons above it: on its own page, and above a row
 * that is open beside its database.
 *
 * There is one panel at a time, about the file that is open. With a row open that is the
 * row, and the buttons above the database behind it close the row first. They used to
 * open the panel of the row, whatever was said above it.
 */
export function usePanels(file: HqFile): PanelButton[] {
  const isOpenFile = useOpenFile((s) => (s.fileId ?? file.id) === file.id);
  const panel = useOpenFile((s) => s.panel);
  return PANELS.filter(
    // An earlier version can hold what was taken out before it was shared.
    ({ id }) => id !== "history" || canDo(file, "editor"),
  ).map((button) => {
    const isOn = isOpenFile && panel === button.id;
    return {
      ...button,
      isOn,
      toggle: () => {
        if (!isOpenFile) peekActions.close();
        else if (button.id === "comments" && !isOn) {
          if (commentOnSelected(file)) return;
          // On a phone the keyboard would cover the comments they may want to read.
          if (matchMedia("(pointer: fine)").matches)
            return openFileActions.writeComment();
        }
        openFileActions.setPanel(isOn ? null : button.id);
      },
    };
  });
}
