import { Extension } from "@tiptap/core";
import type { OpenPage } from "../types";
import { putBlock } from "../inline/common/blocks";
import { adoptPlugin } from "./adopt";
import { typeBelow } from "./typeBelow";
import { uploadPlugin } from "./uploads/uploads";
import { putBookmark, putEmbed } from "./web";
import "./commands";

/** These change the page themselves, some of them again later, so they start after the
    command that called them is done. */
const after = (work: () => void) => {
  queueMicrotask(work);
  return true;
};

/** What the rest of the editor can ask of media, see commands.ts. */
export const Media = Extension.create<
  { page: OpenPage | null },
  { add: (files: File[], at?: number) => void }
>({
  name: "pageMedia",
  addOptions: () => ({ page: null }),
  addStorage: () => ({ add: () => {} }),
  addCommands() {
    const { storage } = this;
    return {
      putFiles:
        (files, at) =>
        ({ dispatch }) =>
          !dispatch || after(() => storage.add(files, at)),
      putBookmark:
        (url, range) =>
        ({ editor, dispatch }) =>
          !dispatch || after(() => void putBookmark(editor, url, range)),
      putEmbed:
        (url, range) =>
        ({ editor, dispatch }) =>
          !dispatch || after(() => putEmbed(editor, url, range)),
      putWebPicture:
        (url, at) =>
        ({ editor, dispatch }) =>
          !dispatch ||
          after(() => {
            putBlock(editor, { type: "image", attrs: { src: url } }, at);
          }),
    };
  },
  addProseMirrorPlugins() {
    const { page } = this.options;
    if (!page || page.readOnly) return [];
    const uploads = uploadPlugin(this.editor, page);
    this.storage.add = uploads.add;
    return [uploads.plugin, adoptPlugin(this.editor, page), typeBelow()];
  },
});
