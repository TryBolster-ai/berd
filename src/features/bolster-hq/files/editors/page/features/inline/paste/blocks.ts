import { type Fragment, Slice } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { pasteWhole } from "../../blocks/paste";
import { insert } from "./insert";

/* Where what comes from another app goes. Text goes into the line with the caret. A
   heading, a list or a table would lose what it is there, so what starts with one goes
   below that line, or in place of an empty one. */

/** What is inside the first and the last block may be cut off, as that is all a browser
    can say about a part of a website. Nothing is put in that a page cannot hold. */
function isSound(content: Fragment) {
  let sound = true;
  content.descendants((node) => {
    sound &&= node.type.validContent(node.content);
    return sound;
  });
  return sound;
}

const linesIn = (content: Fragment) => {
  let lines = 0;
  content.descendants((node) => {
    if (node.isTextblock) lines += 1;
    return !node.isTextblock;
  });
  return lines;
};

/** The same with nothing cut off, when it is for a place of its own. One heading that was
    copied from a website is only its words, unless it was written as Markdown. */
function asBlocks(slice: Slice): Slice | null {
  const { content, openStart, openEnd } = slice;
  if (openStart + openEnd === 0) return slice;
  const isText = content.firstChild?.type.name === "paragraph";
  if (isText || linesIn(content) < 2 || !isSound(content)) return null;
  return new Slice(content, 0, 0);
}

/** Writing goes on below a table that is pasted last. All its cells used to be selected
    then, and the next letter took the place of everything in them. */
function withLineBelow(slice: Slice): Slice {
  const { content, openStart } = slice;
  const last = content.lastChild;
  if (last?.type.name !== "table") return slice;
  const line = last.type.schema.nodes.paragraph.create();
  return new Slice(content.addToEnd(line), openStart, openStart ? 1 : 0);
}

/** Whole blocks that were copied in a page, if that is what they are. */
export const pasteOwn = (view: EditorView, slice: Slice) =>
  pasteWhole(view, withLineBelow(slice));

/** Puts something from another app in the page, but not in a table or in code. */
export function pasteOutside(view: EditorView, slice: Slice) {
  const full = withLineBelow(slice);
  const blocks = asBlocks(full);
  if (!blocks || !pasteWhole(view, blocks)) insert(view, full, true);
}
