import type { Editor } from "@tiptap/core";

/**
 * After a button that is gone once it did its work. Keys would go nowhere otherwise, and
 * the first thing someone does after accepting too much is Mod+Z.
 *
 * Not on a phone, where the keyboard would come up over what was just decided.
 */
export function backToText(editor: Editor) {
  if (!window.matchMedia("(pointer: coarse)").matches) editor.view.focus();
}
