import type { Editor } from "@tiptap/core";
import type { Fragment } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";

/* Where the name of a page ends and its text begins. */

/** From the name to the start of the text, at once. TipTap's own command waits for the
    next frame, and a letter typed before that would still be in the name. */
export function goToStart(editor: Editor) {
  const { state, view } = editor;
  view.dispatch(
    state.tr.setSelection(Selection.atStart(state.doc)).scrollIntoView(),
  );
  view.focus();
}

/**
 * Puts blocks above the text, in one step. An empty line that is there already is used
 * for them.
 *
 * @param isPasted addresses in them become links then, as in anything that is pasted
 */
export function putAtStart(
  { state, view }: Editor,
  blocks: Fragment,
  isPasted = false,
) {
  const { firstChild } = state.doc;
  const isFree =
    firstChild?.type.name === "paragraph" && firstChild.content.size === 0;
  const isNothing = blocks.size === 2 && blocks.firstChild?.isTextblock;
  if (isFree && isNothing) return;
  const { tr } = state;
  tr.replaceWith(0, isFree ? firstChild.nodeSize : 0, blocks);
  tr.setSelection(Selection.near(tr.doc.resolve(blocks.size), -1));
  if (isPasted) tr.setMeta("paste", true).setMeta("uiEvent", "paste");
  view.dispatch(tr);
}
