import { Extension } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { nameUnit, removeUnits, replaceUnit } from "../model/changes";
import { wordsFor } from "../model/convert";
import { caretAt, endOfLine, startOf } from "../model/lines";
import {
  allUnits,
  endOf,
  insideOf,
  isColumns,
  lineOf,
  outermost,
  type Unit,
  unitAround,
  unitById,
} from "../model/units";
import { step } from "./step";

/* Deleting text that is selected over several blocks. The last line comes up to the
   first one, and what is inside its block stays below, as with Backspace at the start of
   a line. The editor's own way only knows nodes, and left an empty bullet behind for a
   line with others inside it. */

const blockOf = ($pos: ResolvedPos): Unit | null => {
  const unit = unitAround($pos);
  return unit && lineOf(unit)?.node === $pos.parent ? unit : null;
};

/** The first and the last block of the selection. Null when it stays in one line, or
    ends in something else, such as a cell of a table. */
function endsOf({ selection }: EditorState | Transaction) {
  if (!(selection instanceof TextSelection)) return null;
  const { $from, $to } = selection;
  if ($from.sameParent($to)) return null;
  const [first, last] = [blockOf($from), blockOf($to)];
  return first && last ? { first, last } : null;
}

export const isOverBlocks = (state: EditorState) => endsOf(state) !== null;

/** Deletes the selected text, and leaves the caret where it was. */
export function eraseText(tr: Transaction) {
  const ends = endsOf(tr);
  if (!ends) {
    tr.deleteSelection();
    return;
  }
  const { first, last } = ends;
  const { $from, $to } = tr.selection;
  const { parentOffset: at } = $from;
  const words = wordsFor(
    $from.parent,
    $to.parent,
    $to.parent.content.cut($to.parentOffset),
  );
  const touched = allUnits(tr.doc).filter(
    (u) => u.pos > first.pos && u.pos <= last.pos && !isColumns(u.node),
  );
  const isOver = (u: Unit) => endOf(u) <= last.pos;
  const id = nameUnit(tr, first);
  // The last block and those it is in only lose their own line.
  const open = touched.filter((u) => !isOver(u)).map((u) => nameUnit(tr, u));
  const whole = outermost(touched.filter(isOver));
  if (whole.length > 0) removeUnits(tr, whole);
  for (const name of open.reverse()) {
    const unit = unitById(tr.doc, name);
    if (unit) replaceUnit(tr, unit, [...insideOf(unit)]);
  }
  const into = unitById(tr.doc, id);
  const line = into && lineOf(into);
  if (!line) return;
  tr.replaceWith(startOf(line) + at, endOfLine(line), words);
  tr.setSelection(caretAt(tr.doc, startOf(line) + at));
}

/** Backspace and Delete. Within one line the browser does it. */
export const eraseSelected = step((tr, state) => {
  if (!isOverBlocks(state)) return false;
  eraseText(tr);
  return true;
});

/** Typing over it and cutting it. For pasting see PlaceForPaste. */
export const EraseText = Extension.create({
  name: "eraseText",
  // Before the "/" menu, which would write its "/" over the text itself.
  priority: 1100,
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleTextInput: ({ state, dispatch }, _from, _to, text) =>
          isOverBlocks(state) &&
          step((tr) => {
            eraseText(tr);
            tr.insertText(text);
            return true;
          })(state, dispatch),
        handleDOMEvents: {
          cut(view, event) {
            const { clipboardData } = event;
            if (!clipboardData || !isOverBlocks(view.state)) return false;
            const { dom, text } = view.serializeForClipboard(
              view.state.selection.content(),
            );
            clipboardData.clearData();
            clipboardData.setData("text/html", dom.innerHTML);
            clipboardData.setData("text/plain", text);
            event.preventDefault();
            return eraseSelected(view.state, view.dispatch);
          },
        },
      },
    }),
  ],
});
