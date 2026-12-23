import type { Editor, Range } from "@tiptap/core";
import { putBlock } from "../inline/common/blocks";
import { embedFor } from "../inline/common/embeds";
import { readWebCard } from "../inline/common/web";
import { blockById } from "../inline/common/blocks";

/** Takes away what the new block comes in place of, such as a pasted address. */
function clear(editor: Editor, range?: Range): number {
  const { selection, tr } = editor.state;
  if (!range) return selection.from;
  if (range.to > range.from)
    editor.view.dispatch(tr.delete(range.from, range.to));
  return range.from;
}

/** The card is there at once, and the title and picture follow when the website
    answers. They are saved with the page, so nobody has to ask that website again. */
export async function putBookmark(editor: Editor, url: string, range?: Range) {
  const at = clear(editor, range);
  const id = putBlock(editor, { type: "bookmark", attrs: { url } }, at);
  const card = await readWebCard(url).catch(() => null);
  const found = editor.isDestroyed ? null : blockById(editor.state.doc, id);
  if (!card || !found || found.node.attrs.url !== url) return;
  editor.view.dispatch(
    editor.state.tr
      .setNodeMarkup(found.pos, undefined, { ...found.node.attrs, ...card })
      // One undo takes the card away, and not first its title.
      .setMeta("addToHistory", false),
  );
}

export function putEmbed(editor: Editor, url: string, range?: Range) {
  if (!embedFor(url)) return void putBookmark(editor, url, range);
  putBlock(editor, { type: "embed", attrs: { url } }, clear(editor, range));
}
