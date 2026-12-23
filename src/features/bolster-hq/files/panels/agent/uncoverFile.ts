import { openFileActions } from "../../screen/useOpenFile";

/** Before something is shown in the file. On a phone the panel lies over all of it, and
    has to close first. */
export function uncoverFile() {
  if (window.matchMedia("(max-width: 767px)").matches)
    openFileActions.setPanel(null);
}
