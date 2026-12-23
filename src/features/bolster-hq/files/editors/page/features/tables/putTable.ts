import { newBlockId } from "@hq-shared/page/extensions.mjs";
import type { Editor } from "@tiptap/core";
import { step } from "../blocks/keys/step";
import { emptyLineAt, goBelow, placeBelow } from "../inline/common/blocks";
import { caretIn } from "./caret";
import { tableById } from "./model/grid";

const ROWS = 3;
const COLUMNS = 3;

/** Starts a table where someone is writing, with the caret in its first cell. */
export function putTable(editor: Editor) {
  step((tr) => {
    const { table, tableRow, tableHeader, tableCell, paragraph } =
      tr.doc.type.schema.nodes;
    const id = newBlockId();
    const row = (r: number) =>
      tableRow.create(
        null,
        Array.from({ length: COLUMNS }, () =>
          (r ? tableCell : tableHeader).create(null, paragraph.create()),
        ),
      );
    const made = table.create(
      { blockId: id },
      Array.from({ length: ROWS }, (_, r) => row(r)),
    );
    const at = tr.selection.from;
    const line = emptyLineAt(tr.doc, at, table);
    const pos = line?.from ?? placeBelow(tr.doc, at, table);
    tr.replaceWith(pos, line?.to ?? pos, made);
    // There is always a line below to go on writing in.
    goBelow(tr, pos + made.nodeSize);
    const put = tableById(tr.doc, id);
    if (put) tr.setSelection(caretIn(tr.doc, put, { row: 0, column: 0 }));
    return true;
  })(editor.state, editor.view.dispatch);
}
