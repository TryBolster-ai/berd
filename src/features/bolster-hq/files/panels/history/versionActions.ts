import { toast } from "sonner";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import { filenameOf, saveBlob } from "../../download";
import { openFileActions, useOpenFile } from "../../screen/useOpenFile";
import {
  canDo,
  type FileVersion,
  type HqFile,
  type FileAccess,
  titleOf,
} from "../../types";
import { fileActions, useFiles } from "../../useFiles";
import { stampOf } from "../when";
import { versionNamed } from "./versionList";
import { loadHistory } from "./useHistory";

/* What people do with an earlier version. Each throws words that can be shown. */

/** Makes a version the newest one and shows it. They may be in another file by the
    time the server has done it, and then that one stays as it is. */
async function bringBack(fileId: string, versionId: string) {
  const isOpen = () => useOpenFile.getState().fileId === fileId;
  // Whatever was typed last belongs in the history too.
  if (isOpen()) await useOpenFile.getState().editor.flush?.();
  await fileApi.restore(fileId, versionId);
  fileActions.put(await fileApi.get(fileId));
  if (isOpen()) openFileActions.showVersion(null);
}

/** Brings a version back as the newest one. Nothing is lost by it, so it does not
    ask first and can be undone. */
export async function restoreVersion(file: HqFile, version: FileVersion) {
  await bringBack(file.id, version.id);
  // The one below it is what the file was just before.
  const { versions } = await fileApi.history(file.id);
  const restored = versions.findIndex((v) => v.restoredFrom === version.id);
  const before = versions[restored + 1];
  toast.success(`Back to ${versionNamed(version)}`, {
    action: before && {
      label: "Undo",
      onClick: () =>
        void bringBack(file.id, before.id).catch((err: Error) =>
          toast.error(err.message),
        ),
    },
  });
  void loadHistory(file.id);
}

const titleThen = (file: HqFile, version: FileVersion) =>
  `${titleOf(file)} (${version.name ?? stampOf(version.updatedAt)})`;

/** Where a copy goes: beside the file, or to the top when they may not add to that
    folder or it is in the trash. It is never for more people than the file was. */
export function placeForCopy(
  file: HqFile,
  files: Record<string, HqFile>,
): { parentId: string | null; access: FileAccess | null } {
  const folder = files[file.parentId ?? ""];
  const beside =
    folder && !folder.trashed && canDo(folder, "editor") ? folder : null;
  const openTo = beside ? beside.everyone : "editor";
  const fewer =
    file.access === "private" || (file.everyone === null && openTo !== null);
  return { parentId: beside?.id ?? null, access: fewer ? "private" : null };
}

/** A new file with what was in it then. Its own history starts there. */
export async function copyVersion(file: HqFile, version: FileVersion) {
  const place = placeForCopy(file, useFiles.getState().files);
  const title = titleThen(file, version);
  let copy: HqFile;
  if (file.kind === "page") {
    const { doc } = await fileApi.page(file.id, version.id);
    copy = await fileActions.create({
      ...place,
      kind: "page",
      title,
      icon: file.icon,
      doc,
    });
  } else {
    const bytes = await fileApi.bytes(file.id, version.id);
    const name = file.ext ? `${title}.${file.ext}` : title;
    copy = await fileApi.upload(bytes, { ...place, name });
    fileActions.put(copy);
  }
  toast.success("Copied to a new file", {
    action: {
      label: "Open",
      onClick: () => useBolsterHqStore.getState().openFile(copy.id),
    },
  });
}

/** Saves the bytes of a version under a name that says which one it is. A page has
    none: it is copied, or saved as it is now. */
export async function downloadVersion(file: HqFile, version: FileVersion) {
  const title = titleThen(file, version);
  saveBlob(
    await fileApi.bytes(file.id, version.id),
    filenameOf({ ...file, title }),
  );
}
