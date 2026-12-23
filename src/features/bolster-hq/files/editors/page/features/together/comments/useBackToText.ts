import type { Editor } from "@tiptap/core";
import { useEffect, useRef } from "react";
import type { Thread } from "../../../../../panels/comments/threads";
import { placeIn } from "../../../../../panels/comments/threads";
import type { FileSelection } from "../../../../../screen/useOpenFile";
import { backToText } from "../backToText";

/** After a comment on some text was sent, the caret is in that text again, to write on
    without the mouse. A comment that is given up leaves the focus where it is. */
export function useBackToText(
  editor: Editor,
  threads: Thread[],
  writing: FileSelection | null,
) {
  const wrote = useRef<string | null>(null);
  useEffect(() => {
    if (writing) {
      wrote.current = JSON.stringify(writing.anchor);
      return;
    }
    const sent = threads.some(
      (t) => JSON.stringify(placeIn(t.first.anchor)) === wrote.current,
    );
    if (!sent) return;
    wrote.current = null;
    backToText(editor);
  }, [editor, threads, writing]);
}
