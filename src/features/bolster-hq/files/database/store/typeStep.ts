import { tell } from "../../drive/tell";
import { canDo, type HqFile } from "../../types";
import type { RowEdit } from "../api";
import {
  type CellValue,
  type Change,
  type Column,
  convertColumn,
  type NewColumn,
  undoOf,
  type Values,
} from "../model";
import { same } from "./cellsStep";
import { today } from "./clock";
import { finder } from "./find";
import { leftOutSaid } from "./leftOut";
import { sendChanges, sendConversion, sendEdits } from "./send";
import { type Database, databaseNow, worldNow } from "./snapshot";
import type { Step } from "./undo";

const LONG_ENOUGH_TO_READ = 12_000;

/**
 * Another type for a column. Taking it back brings the old values back too, except where
 * someone wrote something else in the meantime: that is read as the old type.
 */
export function typeStep(
  { file, props, rows, templates }: Database,
  column: Column,
  to: NewColumn,
): Step {
  const { id } = column;
  const inCell = (row: HqFile) =>
    (row.props?.values as Values | undefined)?.[id] ?? null;
  const old = new Map([...rows, ...templates].map((r) => [r.id, inCell(r)]));
  const pagesNow = () => {
    const now = databaseNow(file.id);
    return [...(now?.rows ?? []), ...(now?.templates ?? [])];
  };
  let left = new Map<string, CellValue>();
  return {
    redo: async () => {
      const isDone = await sendConversion(
        file.id,
        { do: "column.type", id, to },
        (leftOut) => {
          const said = leftOutSaid(column, leftOut);
          if (said) tell(said, { duration: LONG_ENOUGH_TO_READ });
        },
      );
      left = new Map(pagesNow().map((r) => [r.id, inCell(r)]));
      return isDone;
    },
    undo: () => {
      const world = worldNow(file.id);
      const now = databaseNow(file.id)?.props.columns.find((c) => c.id === id);
      if (!world || !now) return null;
      const pages = pagesNow();
      const others = pages.filter((r) => !same(inCell(r), left.get(r.id)));
      const read = convertColumn(
        now,
        column,
        others,
        world,
        finder(world, today()),
      );
      const values = new Map([...old, ...read.values]);
      // The others are read back by the server. One of them among these, and none of
      // all the rows got its old value.
      const theirs = pages.filter((r) => canDo(r, "editor"));
      const edits = theirs.flatMap((r): RowEdit[] => {
        const value = values.get(r.id) ?? null;
        return same(value, inCell(r))
          ? []
          : [{ id: r.id, values: { [id]: value } }];
      });
      return bringBack(
        file.id,
        undoOf(props, { do: "column.put", column }).map((change) =>
          change.do === "column.put"
            ? { ...change, column: { ...read.column, name: now.name } }
            : change,
        ),
        edits,
      );
    },
  };
}

async function bringBack(id: string, changes: Change[], edits: RowEdit[]) {
  const isBack = await sendChanges(id, changes);
  if (isBack && edits.length) await sendEdits(id, edits);
  return isBack;
}
