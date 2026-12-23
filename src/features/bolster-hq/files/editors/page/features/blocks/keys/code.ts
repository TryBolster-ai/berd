import {
  type Command,
  type EditorState,
  TextSelection,
} from "@tiptap/pm/state";
import { step } from "./step";

/* Keys inside code, where a line is only a line. */

const INDENT = "  ";

const inCode = ({ selection }: EditorState) =>
  selection instanceof TextSelection &&
  selection.$from.parent.type.spec.code &&
  selection.$from.sameParent(selection.$to);

/** Enter goes on as far in as the line above, and never leaves the code. */
export const codeEnter = step((tr, state) => {
  if (!inCode(state)) return false;
  const { $from } = state.selection;
  const before = $from.parent.textContent.slice(0, $from.parentOffset);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  tr.insertText(`\n${/^[ \t]*/.exec(line)?.[0] ?? ""}`);
  return true;
});

/** Where each line starts that the selection touches. */
function lineStarts({ selection }: EditorState): number[] {
  const { $from, $to } = selection;
  const text = $from.parent.textContent;
  const starts = [text.lastIndexOf("\n", $from.parentOffset - 1) + 1];
  for (
    let at = text.indexOf("\n", starts[0]);
    at >= 0 && at < $to.parentOffset;
    at = text.indexOf("\n", at + 1)
  )
    starts.push(at + 1);
  return starts;
}

/** Tab moves the text behind the caret, or every line that is selected. */
export const codeIndent = step((tr, state) => {
  if (!inCode(state)) return false;
  if (state.selection.empty) {
    tr.insertText(INDENT);
    return true;
  }
  const start = state.selection.$from.start();
  for (const at of lineStarts(state).reverse())
    tr.insertText(INDENT, start + at);
  return true;
});

export const codeOutdent = step((tr, state) => {
  if (!inCode(state)) return false;
  const { $from } = state.selection;
  const text = $from.parent.textContent;
  for (const at of lineStarts(state).reverse()) {
    const space = /^(\t| {1,2})/.exec(text.slice(at))?.[0].length ?? 0;
    if (space) tr.delete($from.start() + at, $from.start() + at + space);
  }
  return true;
});

/** Safari, and with it the desktop app on a Mac, takes the start of any line for the end
    of the line above. ArrowUp would leave the code from there. */
export const codeUp: Command = (state, dispatch, view) => {
  if (!inCode(state) || !state.selection.empty) return false;
  const { $from } = state.selection;
  const before = $from.parent.textContent.slice(0, $from.parentOffset);
  if (!before.endsWith("\n") || !view?.endOfTextblock("up")) return false;
  const at = before.lastIndexOf("\n", before.length - 2) + 1;
  dispatch?.(
    state.tr
      .setSelection(TextSelection.create(state.doc, $from.start() + at))
      .scrollIntoView(),
  );
  return true;
};
