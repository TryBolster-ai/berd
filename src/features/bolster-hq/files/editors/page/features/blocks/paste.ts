import { Extension } from "@tiptap/core";
import type { Slice } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { eraseText, isOverBlocks } from "./keys/eraseText";
import { newUndoStep } from "./keys/step";
import { isOpenIn } from "./looks/openToggles";
import { freshCopy, insertBlocks } from "./model/changes";
import { caretAt, caretIn, endOfLine, lastLine } from "./model/lines";
import { isList, lineOf, unitById } from "./model/units";
import { lineBlock, putBlocks } from "./put";
import { BlockSelection } from "./select/BlockSelection";

/* Pasting whole blocks, such as ones that were selected and copied, or Markdown. They
   come in place of an empty line or below the line with the caret, like something from
   a menu, and writing goes on behind them. The editor's own way cut the line in two and
   put the caret in the block after them.

   Words from within a line are pasted into the line and are not for this, and neither
   is anything pasted into code or a table. */

function isForBlocks({ doc, selection }: EditorState, slice: Slice) {
  const { content, openStart, openEnd } = slice;
  return (
    openStart + openEnd === 0 &&
    content.size > 0 &&
    doc.type.validContent(content) &&
    selection instanceof TextSelection &&
    !selection.$from.parent.type.spec.code
  );
}

function pasteBlocks(tr: Transaction, state: EditorState, slice: Slice) {
  if (!isForBlocks(state, slice)) return false;
  tr.deleteSelection();
  const here = lineBlock(tr);
  if (!here || lineOf(here)?.node !== tr.selection.$from.parent) return false;
  const blocks = slice.content.content.map(freshCopy);
  putBlocks(tr, blocks);
  const last = blocks[blocks.length - 1];
  const { blockId } = (isList(last) ? last.lastChild : last)?.attrs ?? {};
  const unit = unitById(tr.doc, blockId);
  if (!unit) return true;
  const line = lastLine(unit, isOpenIn(state));
  tr.setSelection(
    line ? caretAt(tr.doc, endOfLine(line)) : caretIn(tr.doc, unit),
  );
  return true;
}

/** Whether it was for whole blocks, which are in the page then. */
export function pasteWhole({ state, dispatch }: EditorView, slice: Slice) {
  const { tr } = state;
  if (!pasteBlocks(tr, state, slice)) return false;
  // By these names addresses in what is pasted become links.
  tr.setMeta("paste", true).setMeta("uiEvent", "paste");
  dispatch(tr.scrollIntoView());
  newUndoStep(state);
  return true;
}

export const PasteBlocks = Extension.create({
  name: "pasteBlocks",
  // After those who make something else of it, such as pictures and tables.
  priority: 90,
  addProseMirrorPlugins: () => [
    new Plugin({
      props: { handlePaste: (view, _event, slice) => pasteWhole(view, slice) },
    }),
  ],
});

/** An empty line below the selected blocks, where what is pasted goes. */
function lineBelow(tr: Transaction, selection: BlockSelection) {
  const end = selection.$to.pos;
  const line = tr.doc.type.schema.nodes.paragraph.create();
  const start = tr.steps.length;
  insertBlocks(tr, end, [line]);
  const at = tr.mapping.slice(start).map(end, -1);
  const from = tr.doc.resolve(at).nodeAfter === null ? at + 1 : at;
  tr.setSelection(caretAt(tr.doc, from + 1));
}

function makePlace({ state, dispatch }: EditorView) {
  const { tr, selection } = state;
  // One step to undo, together with what is pasted.
  newUndoStep(state);
  if (selection instanceof BlockSelection) lineBelow(tr, selection);
  else if (isOverBlocks(state)) eraseText(tr);
  if (tr.docChanged) dispatch(tr);
  return false;
}

/** Before anyone takes the paste: what is pasted over blocks goes below them, and text
    selected over several blocks is deleted in the way of the Backspace key. */
export const PlaceForPaste = Extension.create({
  name: "placeForPaste",
  priority: 1100,
  addProseMirrorPlugins: () => [
    new Plugin({ props: { handlePaste: makePlace } }),
  ],
});
