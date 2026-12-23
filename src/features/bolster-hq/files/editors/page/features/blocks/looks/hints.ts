import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { type EditorState, Plugin, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { unitAround } from "../model/units";

/* What an empty line says, with the words in boxes.css. Titles, lists and quotes always
   say what they are. A plain line only says how to go on where the caret is: a page full
   of hints is hard to read.

   Empty lines are found here and not with ":has" in CSS. With that the browser looked at
   the whole page again for every new line, which was slow in a long one. */

const empties = (doc: Node) => {
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock && node.content.size === 0)
      found.push(
        Decoration.node(pos, pos + node.nodeSize, { class: "is-empty" }),
      );
    return !node.isTextblock;
  });
  return DecorationSet.create(doc, found);
};

/** The plain line that the caret is in, if it is empty. */
function lineToHint({ selection }: EditorState) {
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  const line = $from.parent;
  if (line.type.name !== "paragraph" || line.content.size > 0) return null;
  const unit = unitAround($from);
  // The first line of a list or quote says what that is, and a cell of a table is too
  // small.
  return unit?.node === line ? unit : null;
}

export const Hints = Extension.create({
  name: "blockHints",
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      state: {
        init: (_, { doc }) => empties(doc),
        apply: (tr, found) => (tr.docChanged ? empties(tr.doc) : found),
      },
      props: {
        decorations(state) {
          const found = this.getState(state) ?? DecorationSet.empty;
          const line = lineToHint(state);
          if (!line) return found;
          const { pos, node } = line;
          return found.add(state.doc, [
            Decoration.node(pos, pos + node.nodeSize, { class: "b-hint" }),
          ]);
        },
      },
    }),
  ],
});
