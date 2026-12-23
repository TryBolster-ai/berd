import type { Editor } from "@tiptap/core";
import { lastTint, rememberTint } from "../../blocks/model/tints";

/** Colors the selected text, or takes its color away with null. A color can also be
    behind the text, which is what "==like this==" in Markdown becomes. */
export function tintText(editor: Editor, color: string | null) {
  rememberTint(color);
  const chain = editor.chain().focus().unsetMark("highlight");
  return color
    ? chain.setMark("tint", { color }).run()
    : chain.unsetMark("tint").run();
}

/** Uses the last color again, or takes it off text that has it. */
export function repeatTint(editor: Editor) {
  if (editor.state.selection.empty) return false;
  const color = lastTint();
  return tintText(editor, editor.isActive("tint", { color }) ? null : color);
}
