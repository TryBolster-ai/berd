import { isRow, rowOf } from "./load.mjs";

/* The numbers of rows, for columns that show them. A number is never given twice, and
   stays with its row, also when the column goes or everything goes back to an earlier
   moment. */

const write = (tx, file, props) =>
  tx.exec("UPDATE hq_files SET props_json = ? WHERE id = ?", [
    JSON.stringify(props),
    file.id,
  ]);

/**
 * Keeps numbers for new rows.
 *
 * @param held the database, from step.hold()
 * @returns the first of them, or null when no column shows them
 */
export async function reserveNumbers(tx, held, count) {
  const props = held.props_json && JSON.parse(held.props_json);
  if (!props?.columns?.some((c) => c.type === "counter")) return null;
  const first = props.next ?? 1;
  await write(tx, held, { ...props, next: first + count });
  return first;
}

/**
 * Numbers rows that have none, in the order they were made.
 *
 * @param files the rows and templates
 * @param next the first number that is free
 * @returns the first one that is free after that
 */
export async function numberRows(tx, files, next) {
  const rows = files
    .filter((f) => isRow(rowOf(f)) && !rowOf(f).props?.number)
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.position - b.position,
    );
  let number = next;
  for (const file of rows) {
    const props = file.props_json ? JSON.parse(file.props_json) : {};
    file.props_json = JSON.stringify({ ...props, number });
    await write(tx, file, { ...props, number });
    number += 1;
  }
  return number;
}
