import type { Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { yUndoPluginKey } from "@tiptap/y-tiptap";
import { mergeText } from "../../features/inline/common/mergeText";
import { goToStart } from "./textStart";
import { titleHandle } from "./titleHandle";

/* Enter in the name of a page and Backspace at the start of its text move words from one
   to the other. The undo of a page knows only its text. Undoing such a key used to take
   the words out of one without putting them back in the other, so they were lost or
   there twice. Now the step keeps what the key did to the name. */

interface Renamed {
  before: string;
  after: string;
}
const RENAMED = "pageName";

const undoOf = (editor: Editor) =>
  yUndoPluginKey.getState(editor.state)?.undoManager;

const lastStep = (editor: Editor, which: "undo" | "redo") => {
  const undo = undoOf(editor);
  return (which === "undo" ? undo?.undoStack : undo?.redoStack)?.at(-1);
};

/** Changes the text as a step of its own, which also takes the name back. */
export function changeWithName(
  editor: Editor,
  renamed: Renamed,
  change: () => void,
) {
  const last = lastStep(editor, "undo");
  undoOf(editor)?.stopCapturing();
  change();
  undoOf(editor)?.stopCapturing();
  const step = lastStep(editor, "undo");
  if (step !== last && renamed.before !== renamed.after)
    step?.meta.set(RENAMED, renamed);
}

/** Whether the name was last changed together with the text, so that undo in the name
    is up to the page. What was typed in the name since is up to its own field. */
export const isUndoneByPage = (
  editor: Editor,
  which: "undo" | "redo",
  name: string,
) => {
  const renamed: Renamed | undefined = lastStep(editor, which)?.meta.get(
    RENAMED,
  );
  return renamed?.after === name;
};

export const titleUndo = (editor: Editor) =>
  new Plugin({
    view() {
      const undo = undoOf(editor);
      const onUndone = ({
        stackItem,
        type,
      }: {
        stackItem: { meta: Map<unknown, unknown> };
        type: "undo" | "redo";
      }) => {
        const renamed = stackItem.meta.get(RENAMED) as Renamed | undefined;
        const { title } = titleHandle.get(editor);
        if (!renamed || !title) return;
        const now = title.read();
        // Someone may have typed in the name since then, and keeps that.
        const next = mergeText(renamed.after, renamed.before, now);
        lastStep(editor, type === "undo" ? "redo" : "undo")?.meta.set(RENAMED, {
          before: now,
          after: next,
        });
        title.write(next);
        // To the side the words went to, as the keys themselves do.
        if (next.length > now.length) title.focus(now.length);
        else goToStart(editor);
      };
      undo?.on("stack-item-popped", onUndone);
      return { destroy: () => undo?.off("stack-item-popped", onUndone) };
    },
  });
