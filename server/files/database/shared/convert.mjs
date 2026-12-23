import {
  cleanColumn,
  hasOptions,
  isComputed,
  startingStatuses,
} from "./columns.mjs";
import { readText } from "./text.mjs";
import { cleanValue, isEmpty } from "./values.mjs";

/* Another type for a column that has something in it. Whatever has a form in the new
   type goes along. The browser works it out first, to say what would be lost. */

/** Words with few different ones among them become options. More than this would only
    be a long text cut in pieces. */
const MAX_OPTIONS = 500;

/**
 * @param column as it is now
 * @param to the new type and its settings
 * @param rows of the database
 * @param world to read the cells in, see world.mjs
 * @param find finds people and rows by name, see readText
 * @returns the new `column`, the new `values` by row and the rows that `lost` theirs
 */
export function convertColumn(column, to, rows, world, find) {
  let made = cleanColumn({
    ...pick(column, ["hint"]),
    ...(hasOptions(column) && { options: withGroups(column.options, to.type) }),
    ...to,
    id: column.id,
    name: to.name ?? column.name,
  });
  const values = new Map();
  const lost = [];
  if (isComputed(made)) {
    // Nothing is kept in the cells of these.
    for (const row of rows)
      if (!isComputed(column) && !isEmpty(world.value(row, column))) {
        lost.push(row.id);
        values.set(row.id, null);
      }
    return { column: made, values, lost };
  }
  for (const row of rows) {
    const before = world.value(row, column);
    if (isEmpty(before) || before?.problem) {
      if (row.props?.values?.[column.id] !== undefined)
        values.set(row.id, null);
      continue;
    }
    const read =
      across(column, made, before) ??
      readText(made, world.text(row, column), find);
    if (read?.options) {
      if (made.options.length + read.options.length > MAX_OPTIONS) {
        lost.push(row.id);
        values.set(row.id, null);
        continue;
      }
      made = { ...made, options: [...made.options, ...read.options] };
    }
    const value = cleanValue(made, read?.value ?? null);
    values.set(row.id, value);
    if (value === null && before !== false) lost.push(row.id);
  }
  return { column: cleanColumn(made), values, lost };
}

/** Between types that keep the same thing, without a way through words. */
function across(from, to, value) {
  if (hasOptions(from) && hasOptions(to)) {
    const list = [value].flat();
    return { value: to.type === "multi" ? list : list[0] };
  }
  if (from.type === "relation" && to.type === "relation")
    return from.databaseId === to.databaseId ? { value } : null;
  if (from.type === "number" && to.type === "checkbox")
    return { value: value !== 0 || null };
  if (from.type === "checkbox" && to.type === "number")
    return { value: value ? 1 : 0 };
  if (value?.start && to.type === "date") return { value };
  if (typeof value === "number" && to.type === "number") return { value };
  if (Array.isArray(value) && to.type === "person" && from.type !== "multi")
    return ["createdBy", "changedBy"].includes(from.type) ? { value } : null;
  return null;
}

const pick = (from, keys) =>
  Object.fromEntries(keys.filter((k) => k in from).map((k) => [k, from[k]]));

/** A status sorts its options in three groups. Those that say so by their name go
    where they belong. */
function withGroups(options, type) {
  if (type !== "status") return options.map(({ group: _group, ...o }) => o);
  const guess = (name) => {
    if (/^(done|complete|closed|finished|shipped|cancel|won|lost)/i.test(name))
      return "done";
    if (/(progress|doing|started|review|active|working)/i.test(name))
      return "doing";
    return "todo";
  };
  return options.length
    ? options.map((o) => ({ ...o, group: o.group ?? guess(o.name) }))
    : startingStatuses();
}
