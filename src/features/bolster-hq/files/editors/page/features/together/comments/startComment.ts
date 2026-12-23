import type { Editor } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { openFileActions } from "../../../../../screen/useOpenFile";
import { canDo } from "../../../../../types";
import { anchorOf, type Range } from "../../../places";
import type { OpenPage } from "../../types";

export const mayComment = (page: OpenPage) => {
  const file = page.file();
  return canDo(file, "commenter") && !file.trashed;
};

/** What a comment is about: what is selected, or else the block the caret is in. */
function rangeToComment(state: EditorState): Range | null {
  const { from, to, empty, $from } = state.selection;
  if (!empty) return { from, to };
  for (let depth = $from.depth; depth > 0; depth--)
    if ($from.node(depth).attrs.blockId)
      return blockRange(state, $from.before(depth));
  return null;
}

/** The text of a block, or the block itself when it has none. */
export function blockRange(state: EditorState, pos: number): Range | null {
  const node = state.doc.nodeAt(pos);
  if (!node) return null;
  return node.isTextblock && node.content.size > 0
    ? { from: pos + 1, to: pos + 1 + node.content.size }
    : { from: pos, to: pos + node.nodeSize };
}

/**
 * Opens the panel to write a comment on this text.
 *
 * @param quote what to show of it, and to find it by when it was moved. The text itself
 *   when left out.
 */
export function startComment(
  editor: Editor,
  page: OpenPage,
  range = rangeToComment(editor.state),
  quote?: string,
): boolean {
  const found = range && mayComment(page) && anchorOf(editor.state, range);
  if (!found) return false;
  const anchor = quote ? { ...found, quote } : found;
  openFileActions.startComment({ text: anchor.quote, anchor });
  return true;
}
