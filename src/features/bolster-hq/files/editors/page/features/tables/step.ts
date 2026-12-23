import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { newUndoStep } from "../blocks/keys/step";
import { caretIn } from "./caret";
import type { TableChange } from "./model/change";
import {
  chosenArea,
  countOf,
  type Lines,
  selectLines,
  tableById,
} from "./model/grid";

/**
 * Changes a table as one thing to undo, with everything the change says comes after it.
 *
 * @param id the id of the table, because others may have written above it since a menu
 *   was opened
 */
export function changeTable(editor: Editor, id: string, change: TableChange) {
  // Undo brings back what was selected before. That has to be a caret, because the
  // cells of a selection may be others by then.
  putCaretBack(editor);
  newUndoStep(editor.state);
  let next: ReturnType<TableChange> = change;
  while (next) {
    const { tr } = editor.state;
    const table = tableById(tr.doc, id);
    if (!table) break;
    next = next(tr, table);
    if (tr.docChanged || tr.selectionSet)
      editor.view.dispatch(next ? tr : tr.scrollIntoView());
  }
  newUndoStep(editor.state);
}

/** The same change, and after all of it these lines are selected. */
export const andShow = (
  change: ReturnType<TableChange>,
  id: string,
  lines: Lines,
): TableChange => {
  const showing: TableChange = (tr) => showLines(tr, id, lines);
  return change
    ? (tr, table) => andShow(change(tr, table), id, lines)
    : showing;
};

/** Shows which lines something is about, or where they went. */
function showLines(tr: Transaction, id: string, lines: Lines) {
  const table = tableById(tr.doc, id);
  if (!table) return;
  const last = countOf(table, lines.axis) - 1;
  if (last < 0) return;
  tr.setSelection(
    selectLines(tr.doc, table, {
      axis: lines.axis,
      from: Math.min(lines.from, last),
      to: Math.min(lines.to, last),
    }),
  );
}

/** In place of selected cells, a caret in the first of them. */
function putCaretBack(editor: Editor) {
  const { state, view } = editor;
  const area = chosenArea(state);
  if (area && state.selection instanceof CellSelection)
    view.dispatch(
      state.tr.setSelection(
        caretIn(state.doc, area.table, {
          row: area.rows.from,
          column: area.columns.from,
        }),
      ),
    );
}

/** After a menu, typing goes on in a cell. */
export function leaveCells(editor: Editor) {
  putCaretBack(editor);
  editor.view.focus();
}
