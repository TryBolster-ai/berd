import { type Editor, Extension } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { PageFeature } from "../../features/types";
import { titleHandle } from "./titleHandle";
import { changeWithName, titleUndo } from "./titleUndo";

/* The name of a page is typed like its first line, although it is not in the text:
   the caret goes from one to the other, and Backspace at the start of the text puts
   that line behind the name. One undo takes that back in both. */

/** The caret is in the first line of the first block, or that block is a picture or
    something else that is chosen as a whole. */
function isAtTop({ state, view }: Editor, key: "up" | "left") {
  const { selection } = state;
  const { $from, empty } = selection;
  for (let depth = 0; depth < $from.depth; depth++)
    if ($from.index(depth) > 0) return false;
  if (!$from.parent.isTextblock)
    return selection instanceof NodeSelection && $from.index() === 0;
  if (!empty) return false;
  return key === "left" ? $from.parentOffset === 0 : view.endOfTextblock("up");
}

/** Only plain text. A heading or a list becomes plain text first, as anywhere. */
function joinTitle(editor: Editor) {
  const { title } = titleHandle.get(editor);
  const { state, view } = editor;
  const { $from } = state.selection;
  const line = $from.parent;
  if (!title || $from.depth !== 1 || line.type.name !== "paragraph")
    return false;
  if (line.attrs.indent || !isAtTop(editor, "left")) return false;
  const words = line.textBetween(0, line.content.size, " ", (node) =>
    node.type.name === "mention" ? String(node.attrs.label ?? "") : "",
  );
  // A picture or formula in the line has no place in a name.
  if (line.content.size > 0 && !words) return false;
  const { tr, doc, schema } = state;
  if (doc.childCount > 1) tr.delete(0, line.nodeSize);
  else tr.replaceWith(0, line.nodeSize, schema.nodes.paragraph.create());
  const before = title.read();
  const after = before + words;
  changeWithName(editor, { before, after }, () => view.dispatch(tr));
  if (words) title.write(after);
  title.focus(before.length);
  return true;
}

const TitleKeys = Extension.create({
  name: "titleKeys",
  // Before the blocks, which have nothing above the first one.
  priority: 200,
  addKeyboardShortcuts() {
    const { editor } = this;
    const go = (key: "up" | "left") => () => {
      const { title } = titleHandle.get(editor);
      if (!title || !isAtTop(editor, key)) return false;
      title.focus();
      return true;
    };
    return {
      ArrowUp: go("up"),
      ArrowLeft: go("left"),
      Backspace: () => joinTitle(editor),
    };
  },
  addProseMirrorPlugins() {
    return [titleUndo(this.editor)];
  },
});

export const titleKeys: PageFeature = {
  extensions: (page) => (page.readOnly ? [] : [TitleKeys]),
};
