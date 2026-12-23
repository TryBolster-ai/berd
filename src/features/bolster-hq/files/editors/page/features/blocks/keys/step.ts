import type { Command, EditorState, Transaction } from "@tiptap/pm/state";
import { yUndoPluginKey } from "@tiptap/y-tiptap";

/** From here on, what is done can be undone by itself. Yjs would otherwise take it back
    together with what was typed right before it. */
export function newUndoStep(state: EditorState) {
  yUndoPluginKey.getState(state)?.undoManager.stopCapturing();
}

/**
 * A key that changes blocks, as one step to undo.
 *
 * @param change changes the page in `tr` and says whether the key was for it. The key
 *   is used up also when there was nothing to change, so that Tab never leaves the page.
 */
export const step =
  (change: (tr: Transaction, state: EditorState) => boolean): Command =>
  (state, dispatch) => {
    const { tr } = state;
    if (!change(tr, state)) return false;
    if (dispatch && (tr.docChanged || tr.selectionSet)) {
      if (tr.docChanged) newUndoStep(state);
      dispatch(tr.scrollIntoView());
      if (tr.docChanged) newUndoStep(state);
    }
    return true;
  };
