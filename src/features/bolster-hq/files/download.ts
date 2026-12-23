import { fileApi } from "./api";
import { openFileActions } from "./screen/useOpenFile";
import { type HqFile, titleOf } from "./types";

/** What a file is called on someone's computer. */
export const filenameOf = (file: Pick<HqFile, "kind" | "title" | "ext">) =>
  // Not allowed in names on Windows or macOS.
  `${titleOf(file).replace(/[\\/:*?"<>|]/g, "-")}${file.kind === "page" ? ".md" : file.ext ? `.${file.ext}` : ""}`;

export function saveBlob(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** What a file is on someone's computer, with what was typed a moment ago. A page is
    Markdown. */
export async function readForDownload(
  file: HqFile,
  { versionId, signal }: { versionId?: string; signal?: AbortSignal } = {},
): Promise<Blob> {
  if (!versionId) await openFileActions.flush(file.id);
  return file.kind === "page"
    ? new Blob([await fileApi.markdown(file.id)], { type: "text/markdown" })
    : fileApi.bytes(file.id, versionId, signal);
}

export async function downloadFile(file: HqFile, versionId?: string) {
  saveBlob(await readForDownload(file, { versionId }), filenameOf(file));
}
