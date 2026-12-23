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
        // With something selected in the file, the button is for a comment on that.
        else if (button.id === "comments" && !isOn) {
          if (useOpenFile.getState().editor.comment?.()) return;
        }
        openFileActions.setPanel(isOn ? null : button.id);
      },
    };
  });
}
