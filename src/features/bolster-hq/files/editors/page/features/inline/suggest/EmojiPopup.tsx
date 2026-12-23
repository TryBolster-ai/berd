import type { Editor } from "@tiptap/core";
import { EmojiPicker } from "@/features/bolster-hq/chat/EmojiPicker";
import { Floating, rectOfText } from "../common/Floating";
import { heldRange, holdText } from "../common/held";
import { perEditor } from "../common/perEditor";

const picker = perEditor(() => ({ open: false }));

/** Opens HQ's emoji picker where the caret is. */
export function openEmojiPicker(editor: Editor) {
  const { from, to } = editor.state.selection;
  holdText(editor, { from, to });
  picker.set(editor, { open: true });
}

export function EmojiPopup({ editor }: { editor: Editor }) {
  const open = picker.use(editor, (s) => s.open);
  if (!open) return null;
  const close = () => {
    picker.set(editor, { open: false });
    holdText(editor, null);
  };
  return (
    <Floating
      editor={editor}
      anchor={() => {
        const range = heldRange(editor);
        return range && rectOfText(editor, range.from);
      }}
      onClose={close}
      className="b-floating-bare"
      room={360}
    >
      <EmojiPicker
        onPick={(char) => {
          const range = heldRange(editor);
          close();
          if (range) editor.chain().focus().insertContentAt(range, char).run();
        }}
        onClose={(escaped) => {
          close();
          if (escaped) editor.commands.focus();
        }}
      />
    </Floating>
  );
}
