import type { Slice } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";

/**
 * Puts something in place of the selection, as part of a paste.
 *
 * @param isRich whether addresses in it become links. TipTap does that for what it takes
 *   for pasted by the second name.
 */
export function insert(
  { state, dispatch }: EditorView,
  slice: Slice,
  isRich = false,
) {
  const tr = state.tr.replaceSelection(slice).scrollIntoView();
  if (isRich) tr.setMeta("uiEvent", "paste");
  dispatch(tr.setMeta("paste", true));
}
