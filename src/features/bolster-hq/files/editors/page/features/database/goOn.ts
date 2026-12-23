import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import { perEditor } from "../inline/common/perEditor";

/* Whoever puts a database in a page goes on with it at once, by naming it or by
   choosing which one to show. For everyone else, and when the page is opened again, it
   is a block like any other. */

const last = perEditor<{ block: { id: string; caret: number } | null }>(() => ({
  block: null,
}));

/** This person just made the block with this id. */
export const goOnIn = (editor: Editor, id: string) =>
  last.set(editor, { block: { id, caret: editor.state.selection.from } });

/** Calls back once for the block that was just made, unless its maker is already
    writing somewhere else. */
export function useGoOn(editor: Editor, id: string, go: () => void) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it appears
  useEffect(() => {
    const { block } = last.get(editor);
    if (block?.id !== id) return;
    last.set(editor, { block: null });
    if (editor.isFocused && editor.state.selection.from === block.caret) go();
  }, []);
}
