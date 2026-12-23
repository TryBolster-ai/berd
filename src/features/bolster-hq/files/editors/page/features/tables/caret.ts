import type { Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { cellAt, cellPos, type Spot, type TableAt } from "./model/grid";

/** The caret behind what is written in a cell. */
export function caretIn(doc: Node, table: TableAt, spot: Spot): TextSelection {
  const size = cellAt(table, spot)?.child(0).content.size ?? 0;
  return TextSelection.create(doc, cellPos(table, spot) + 2 + size);
}
