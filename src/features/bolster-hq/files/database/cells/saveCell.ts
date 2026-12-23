import type { HqFile } from "../../types";
import type { RowEdit } from "../api";
import {
  type CellValue,
  type Change,
  type Column,
  type Option,
  TITLE,
} from "../model";
import { databaseActions } from "../store/actions";

/** One cell as an edit. The name of a row is not in its values, because it is also what
    its page is called. */
export const cellEdit = (
  rowId: string,
  column: Pick<Column, "id">,
  value: CellValue,
): RowEdit =>
  column.id === TITLE
    ? { id: rowId, title: String(value ?? "") }
    : { id: rowId, values: { [column.id]: value } };

/** Adds options before the cell that has them. */
export const optionChanges = (
  column: Pick<Column, "id">,
  options: Option[] = [],
): Change[] =>
  options.map((option) => ({ do: "option.add", column: column.id, option }));

export const saveCell = (
  databaseId: string,
  row: Pick<HqFile, "id">,
  column: Pick<Column, "id">,
  value: CellValue,
  options?: Option[],
) =>
  databaseActions.save(databaseId, {
    changes: optionChanges(column, options),
    edits: [cellEdit(row.id, column, value)],
  }).saved;
