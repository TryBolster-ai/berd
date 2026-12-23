import { type Editor, Extension } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { perEditor } from "../inline/common/perEditor";
import {
  chosenArea,
  columnsOf,
  rowsOf,
  type Span,
  tableById,
} from "./model/grid";

/* The menu of a block selects the whole block first. Its lines about a row and a column
   are for the cell the caret was in before that, so that cell is remembered. */

interface Last {
  area: { id: string; rows: Span; columns: Span } | null;
}
const last = perEditor<Last>(() => ({ area: null }));

export const LastArea = Extension.create({
  name: "lastTableArea",
  onSelectionUpdate() {
    const { editor } = this;
    const area = chosenArea(editor.state);
    if (area)
      last.set(editor, {
        area: {
          id: area.table.node.attrs.blockId,
          rows: area.rows,
          columns: area.columns,
        },
      });
    // Writing somewhere else is the end of it.
    else if (editor.state.selection instanceof TextSelection)
      last.set(editor, { area: null });
  },
});

/** The selected rows and columns, also while the table is selected as a block. */
export function areaIn(editor: Editor): ReturnType<typeof chosenArea> {
  const now = chosenArea(editor.state);
  if (now) return now;
  const { area } = last.get(editor);
  const table = area && tableById(editor.state.doc, area.id);
  if (!area || !table) return null;
  const isThere =
    area.rows.to < rowsOf(table) && area.columns.to < columnsOf(table);
  return isThere ? { table, rows: area.rows, columns: area.columns } : null;
}
