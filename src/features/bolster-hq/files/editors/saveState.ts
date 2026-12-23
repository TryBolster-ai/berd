import { toast } from "sonner";
import { filenameOf, saveBlob } from "../download";
import {
  openFileActions,
  type SaveState,
  useOpenFile,
} from "../screen/useOpenFile";
import { type HqFile, titleOf } from "../types";

/* What people see of how saving goes. */

/** In the header of the file. Another one may be open by the time the last save of this
    one is done. */
export function showSave(
  fileId: string,
  save: SaveState,
  problem: string | null = null,
) {
  if (useOpenFile.getState().fileId === fileId)
    openFileActions.setSave(save, problem);
}

/** Call when a file is shown that cannot be changed here. What the header says about
    saving came from the editor before, which they left for an earlier version, or lost
    the right to. */
export const showNothingToSave = (fileId: string) => showSave(fileId, "saved");

/** The editor is gone and the server does not take what was in it. This stays until
    they have seen it, because it is the last chance to keep their work. */
export function tellNotSaved(
  file: Pick<HqFile, "kind" | "title" | "ext">,
  bytes: Blob | null,
  err: unknown,
) {
  toast.error(`${titleOf(file)} could not be saved`, {
    description: (err as Error).message,
    duration: Number.POSITIVE_INFINITY,
    action: bytes && {
      label: "Download it",
      onClick: () => saveBlob(bytes, filenameOf(file)),
    },
  });
}
