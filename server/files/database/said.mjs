import { FileError } from "../errors.mjs";
import {
  cleanValue,
  hasOptions,
  isComputed,
  readText,
  TITLE,
} from "./shared/index.mjs";

/* Agents name columns, options, people and rows as people do: "Stage", "Won", "Ben
   Okafor". A database keeps ids. This goes from one to the other, for an agent
   anywhere in HQ and for the one beside an open database. */

export const columnBy = (columns, name) => {
  const word = String(name).trim().toLowerCase();
  const found =
    columns.find((c) => c.name.toLowerCase() === word) ??
    columns.find((c) => c.id === name);
  if (found) return found;
  throw new FileError(
    `There is no column "${name}". There are: ${columns.map((c) => c.name).join(", ")}`,
  );
};

/** A database as this person sees it, without the rows that are not for them. */
export async function openFor(loader, userId, databaseId) {
  const { file } = await loader.open(userId, databaseId);
  const world = await loader.world(userId, file.id);
  const { columns, rows } = world.databases.get(file.id);
  return {
    file,
    world,
    columns,
    rows,
    find: await loader.finder(userId, world),
  };
}

/** Links to rows this person may not see stay. Nobody takes away what they do not know
    of, and an agent would never have said that it did. */
const withUnseen = (world, row, column, value) => {
  if (!row || column.type !== "relation" || column.mirrorOf) return value;
  const seen = world.rowsById(column.databaseId);
  const unseen = (row.props?.values?.[column.id] ?? []).filter(
    (id) => !seen.has(id),
  );
  return unseen.length
    ? cleanValue(column, [...unseen, ...(value ?? [])])
    : value;
};

/**
 * What an agent wrote for some rows, as the database keeps it.
 *
 * @param opened see openFor
 * @param list for each row, its values by the name of the column. An empty text
 *   empties a cell
 * @param ids of the rows that change, in the same order, or nothing for new ones
 * @returns the rows, and as `options` the choices that have to be added to columns first
 */
export function readRows({ columns, rows, world, find }, list, ids = []) {
  const options = [];
  let known = columns;
  const read = (column, value) => {
    if (isComputed(column))
      throw new FileError(`HQ works out "${column.name}" itself`);
    const found = readText(
      column,
      Array.isArray(value) ? value.join(", ") : String(value ?? ""),
      find,
    );
    if (!found) throw new FileError(`"${value}" does not fit "${column.name}"`);
    for (const option of found.options ?? []) {
      options.push({ column: column.id, option });
      known = known.map((c) =>
        c.id === column.id ? { ...c, options: [...c.options, option] } : c,
      );
    }
    return found.value;
  };
  const ready = list.map((said, i) => {
    const row = rows.find((r) => r.id === ids[i]);
    const out = { ...(ids[i] && { id: ids[i] }), values: {} };
    for (const [name, value] of Object.entries(said ?? {})) {
      const column = columnBy(known, name);
      if (column.id === TITLE) out.title = String(value ?? "");
      else
        out.values[column.id] = withUnseen(
          world,
          row,
          column,
          read(column, value),
        );
    }
    return out;
  });
  return { rows: ready, options };
}

/** What a column is, for a model. */
export const describeColumn = (column) => {
  if (column.id === TITLE) return `${column.name} (the name of the row)`;
  const more = hasOptions(column)
    ? `: ${column.options.map((o) => o.name).join(", ") || "no options yet"}`
    : isComputed(column)
      ? ", HQ works it out"
      : "";
  return `${column.name} (${column.type}${more})`;
};
