import { fileApi } from "../api";
import { type HqFile, titleOf } from "../types";
import { isRefusal } from "./refusal";

/** A copy of the file next to it, for the version of whoever saved last. The server
    makes it, and never shows a copy to more people than the file. */
export async function copyBeside(file: HqFile) {
  const title = `${titleOf(file)} (my version)`;
  try {
    return await fileApi.copy(file.id, { title, parentId: file.parentId });
  } catch (err) {
    // They may change this file but not add others to its folder.
    if (!isRefusal(err) || err.status !== 403) throw err;
    return fileApi.copy(file.id, { title, parentId: null });
  }
}
