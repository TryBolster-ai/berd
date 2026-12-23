import { Plugin, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { newUndoStep } from "../blocks/keys/step";
import { clearCells } from "./model/change";
import { cellPos, chosenArea, tableById } from "./model/grid";

/**
 * Typing with cells selected empties them and writes in the first one, as in a
 * spreadsheet. The editor itself would go on in whichever cell the selection ended in.
 */
export const typeOver = () =>
  new Plugin({
    props: {
      handleTextInput(view, _from, _to, text) {
        const { state } = view;
        const area = chosenArea(state);
        if (!area || !(state.selection instanceof CellSelection)) return false;
        const { table, rows, columns } = area;
        const { tr } = state;
        clearCells(tr, table, rows, columns);
        const now = tableById(tr.doc, table.node.attrs.blockId);
        if (!now) return false;
        const at = cellPos(now, { row: rows.from, column: columns.from }) + 2;
        tr.insertText(text, at).setSelection(
          TextSelection.create(tr.doc, at + text.length),
        );
        // The next letters belong to the same step.
        newUndoStep(state);
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
