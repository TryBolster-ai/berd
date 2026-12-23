import { fileApi } from "@/features/bolster-hq/files/api";
import { downloadFile, saveBlob } from "@/features/bolster-hq/files/download";
import { chooseFiles } from "@/features/bolster-hq/files/drive/dropped";
import { tellBusy, tellProblem } from "@/features/bolster-hq/files/drive/tell";
import { fileActions, fileOf } from "@/features/bolster-hq/files/useFiles";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { OpenPage } from "../../types";
import { changeBlock } from "../../inline/common/blocks";
import { HQ_PICTURE } from "../../inline/common/pictures";
import { readWebPicture } from "../../inline/common/web";

/** The file a block shows, when it is one of HQ. */
export function fileIdOf({ type, attrs }: ProseMirrorNode): string | null {
  const src = String(attrs.src ?? "");
  if (type.name === "image")
    return src.startsWith(HQ_PICTURE) ? src.slice(HQ_PICTURE.length) : null;
  return type.name === "fileBlock" ? String(attrs.id ?? "") : null;
}

/** Lets them choose another file for a block, which keeps its size and caption. */
export async function replaceFile(
  editor: Editor,
  page: OpenPage,
  id: string,
  isPicture: boolean,
) {
  const [data] = await chooseFiles({
    multiple: false,
    accept: isPicture ? "image/*" : "",
  });
  if (!data) return;
  const stop = new AbortController();
  const busy = tellBusy(`Uploading ${data.name}`, () => stop.abort());
  try {
    const file = await fileApi.upload(
      data,
      { name: data.name, parentId: page.id, inPage: "1" },
      { signal: stop.signal },
    );
    fileActions.put(file);
    if (!editor.isDestroyed)
      changeBlock(
        editor,
        id,
        isPicture ? { src: `${HQ_PICTURE}${file.id}` } : { id: file.id },
      );
  } catch (err) {
    if (!stop.signal.aborted) tellProblem(err);
  } finally {
    busy.end();
  }
}

export async function downloadBlock(node: ProseMirrorNode) {
  try {
    const id = fileIdOf(node);
    const file = id && fileOf(id);
    if (file) await downloadFile(file);
    else if (node.type.name === "image")
      saveBlob(await readWebPicture(String(node.attrs.src)), "Picture");
  } catch (err) {
    tellProblem(err);
  }
}
