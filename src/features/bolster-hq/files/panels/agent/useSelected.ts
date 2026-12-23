import { useEffect, useState } from "react";
import { useOpenFile } from "../../screen/useOpenFile";

const MOMENTS = ["selectionchange", "pointerup", "keyup", "focusin"] as const;

/**
 * The text that is selected in the open file, to ask about it. It stays while the
 * person writes their question, because each editor keeps its own selection.
 *
 * Editors do not say when it changes, so it is read after anything that can change it.
 */
export function useSelected() {
  const editor = useOpenFile((s) => s.editor);
  const [text, setText] = useState("");
  /** Taken off the question. Selecting something else brings it back. */
  const [without, setWithout] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      const now = editor.selection?.()?.text.trim() ?? "";
      setText(now);
      setWithout((off) => (off === now ? off : null));
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    read();
    for (const name of MOMENTS) document.addEventListener(name, soon);
    return () => {
      cancelAnimationFrame(frame);
      for (const name of MOMENTS) document.removeEventListener(name, soon);
    };
  }, [editor]);

  return {
    selected: text === without ? "" : text,
    leaveOut: () => setWithout(text),
  };
}
