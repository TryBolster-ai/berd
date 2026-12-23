import { toast } from "sonner";
import { printFile } from "../../pdfCopy";
import type { HqFile } from "../../types";
import type { OfficeSession } from "./session";

/* Keys for an office file that is open. While the keyboard is in the editor, they come from
   the frame, see office/src/editor/keys.js. This is for the rest of the time. */

/** By its place on the keyboard: on a Mac, Alt makes another letter of it. */
const COMMENT = "KeyM";
const PRINT = "p";

/** @returns what ends it */
export function listenForKeys(file: HqFile, session: OfficeSession) {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.shiftKey) return;
    if (e.altKey && e.code === COMMENT) session.commentHere();
    else if (!e.altKey && e.key.toLowerCase() === PRINT)
      // The browser would print HQ's page, with an empty place for the file.
      printFile(file).catch((err: Error) => toast.error(err.message));
    else return;
    e.preventDefault();
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
