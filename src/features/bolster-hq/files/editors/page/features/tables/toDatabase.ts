import type { Editor } from "@tiptap/core";
import { newRowsOf } from "../../../../database/io/fromCells";
import { databaseActions } from "../../../../database/store/actions";
import { tell, tellProblem } from "../../../../drive/tell";
import { fileActions } from "../../../../useFiles";
import type { OpenPage } from "../types";
import {
  columnsOf,
  hasHeaderRow,
  rowsOf,
  type TableAt,
  tableById,
} from "./model/grid";
import { textOfCells } from "./model/words";
import { changeTable } from "./step";

/**
 * Makes a database of a table, in its place. What kind of thing is in each column is
 * worked out from what is written there. Undo brings the table back, and the database
 * stays among the files of the page.
 *
 * The table stays as it is when someone writes in it meanwhile, so that no words are
 * lost.
 */
export async function toDatabase(editor: Editor, page: OpenPage, id: string) {
  const table = tableById(editor.state.doc, id);
  if (!table) return;
  try {
    const { props, rows } = newRowsOf(cellsOf(table));
    const file = await fileActions.create({
      kind: "database",
      title: "",
      parentId: page.id,
      props: { ...props },
    });
    // Why the server did not take the rows is on screen by then.
    const isFilled =
      rows.length === 0 || (await databaseActions.addRows(file.id, rows).saved);
    if (isFilled && !editor.isDestroyed && putInPlace(editor, table, file.id))
      return;
    await fileActions.trash(file.id);
    if (isFilled && !editor.isDestroyed)
      tell("Someone changed the table just now. Try it again.");
  } catch (err) {
    tellProblem(err);
  }
}

/** False when the table is not what it was any more. */
function putInPlace(editor: Editor, table: TableAt, databaseId: string) {
  let isDone = false;
  changeTable(editor, table.node.attrs.blockId, (tr, { pos, node }) => {
    if (!node.eq(table.node)) return;
    const block = tr.doc.type.schema.nodes.database.create({
      id: databaseId,
      indent: node.attrs.indent,
    });
    tr.replaceWith(pos, pos + node.nodeSize, block);
    isDone = true;
  });
  return isDone;
}

/** Everything as text, with a first row that names the columns. */
function cellsOf(table: TableAt): string[][] {
  const width = columnsOf(table);
  const cells = textOfCells(
    table,
    { from: 0, to: rowsOf(table) - 1 },
    { from: 0, to: width - 1 },
  );
  if (hasHeaderRow(table)) return cells;
  const names = Array.from({ length: width }, (_, i) =>
    i ? `Column ${i + 1}` : "Name",
  );
  return [names, ...cells];
}
