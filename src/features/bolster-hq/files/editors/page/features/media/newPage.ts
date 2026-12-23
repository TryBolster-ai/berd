import type { Editor } from "@tiptap/core";
import { tellProblem } from "@/features/bolster-hq/files/drive/tell";
import { fileActions } from "@/features/bolster-hq/files/useFiles";
import type { OpenPage } from "../types";
import { putBlock } from "../inline/common/blocks";
import { openHqFile } from "../inline/common/files";
import { keepPlace } from "../inline/common/held";

/** Makes a page inside this one, shows it here on a line and opens it to write in, as
    "/page" does in Notion. */
export async function putNewPage(editor: Editor, page: OpenPage) {
  const place = keepPlace(editor, editor.state.selection.from);
  try {
    const file = await fileActions.create({
      kind: "page",
      title: "",
      parentId: page.id,
    });
    const at = place();
    if (at !== null)
      putBlock(editor, { type: "pageLink", attrs: { id: file.id } }, at);
    openHqFile(file.id);
  } catch (err) {
    tellProblem(err);
  }
}
