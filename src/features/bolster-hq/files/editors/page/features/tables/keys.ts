import type { Command } from "@tiptap/pm/state";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { step } from "../blocks/keys/step";
import { goBelow } from "../inline/common/blocks";
import { caretIn } from "./caret";
import { deleteLines, insertRows, isBlank } from "./model/change";
import {
  chosenArea,
  columnsOf,
  rowsOf,
  tableAround,
  tableById,
} from "./model/grid";

/* Tab and the arrows come from the table of the editor itself. These are the keys it
   does not have. */

/** To the cell below. Below the last row a new one is made. An empty last row goes away
    and the caret below the table, as an empty item leads out of a list. */
export const enterCell: Command = (state, dispatch, view) => {
  const at = tableAround(state.selection.$from);
  if (!at || !(state.selection instanceof TextSelection)) return false;
  const { spot, ...table } = at;
  const last = rowsOf(table) - 1;
  if (spot.row < last) {
    dispatch?.(
      state.tr
        .setSelection(caretIn(state.doc, table, { ...spot, row: spot.row + 1 }))
        .scrollIntoView(),
    );
    return true;
  }
  return step((tr) => {
    if (
      last > 0 &&
      isBlank(table, { axis: "row", from: last, to: last }) &&
      spot.column === 0
    ) {
      deleteLines(tr, table, { axis: "row", from: last, to: last });
      const after = table.pos + (tr.doc.nodeAt(table.pos)?.nodeSize ?? 0);
      const next = tr.doc.resolve(after).nodeAfter;
      const isFree = next?.type.name === "paragraph" && !next.content.size;
      if (!isFree)
        tr.insert(after, tr.doc.type.schema.nodes.paragraph.create());
      goBelow(tr, after);
      return true;
    }
    insertRows(tr, table, last + 1);
    const longer = tableById(tr.doc, table.node.attrs.blockId);
    if (longer)
      tr.setSelection(caretIn(tr.doc, longer, { ...spot, row: last + 1 }));
    return true;
  })(state, dispatch, view);
};

/** With cells selected, Escape and Enter go back to writing in the first of them. */
export const leaveSelection: Command = (state, dispatch) => {
  const area = chosenArea(state);
  if (!area || !(state.selection instanceof CellSelection)) return false;
  dispatch?.(
    state.tr.setSelection(
      caretIn(state.doc, area.table, {
        row: area.rows.from,
        column: area.columns.from,
      }),
    ),
  );
  return true;
};

/** The first time the words in the cell, then the whole table. After that the key is
    for the page. */
export const selectMore: Command = (state, dispatch) => {
  const area = chosenArea(state);
  if (!area) return false;
  const { selection } = state;
  if (selection instanceof CellSelection) return false;
  const { $from, $to } = selection;
  const hasAll = $from.parentOffset === 0 && $to.pos === $to.end();
  const { table } = area;
  if (!hasAll) {
    dispatch?.(
      state.tr.setSelection(
        TextSelection.create(state.doc, $from.start(), $from.end()),
      ),
    );
    return true;
  }
  const corner = table.pos + 2;
  const lastRow = table.node.child(rowsOf(table) - 1);
  const end =
    table.pos +
    table.node.nodeSize -
    2 -
    lastRow.child(columnsOf(table) - 1).nodeSize;
  dispatch?.(
    state.tr.setSelection(CellSelection.create(state.doc, corner, end)),
  );
  return true;
};
