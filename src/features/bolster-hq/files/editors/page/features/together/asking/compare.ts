import type { Node } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { asSuggestion } from "../suggesting/suggestion";

/** The answer with what is different from the text marked in it, word by word, the
    same way as a suggestion in the page. */
export function compared(before: Node, after: Node): Node {
  const state = EditorState.create({ doc: before });
  if (before.eq(after)) return after;
  // All of it, or a word would be cut where two words happen to end the same.
  const wanted = state.tr.replaceWith(0, before.content.size, after.content);
  // Nobody's in particular: these marks are only looked at.
  const by = { id: "answer", user: "answer" };
  return asSuggestion(wanted, state, by, false).doc;
}
