import { asDate, dayOf, daysBetween, shiftDate, startOf } from "./dates.mjs";
import { compareValues } from "./formula/run.mjs";
import { resultText } from "./text.mjs";
import { isEmpty } from "./values.mjs";

/* The order of rows, and the groups they are shown in. */

/** What rows are compared by. Options go by their own order, because "To do" belongs
    before "Done", and people and links by their names. */
function sortKey(value, kind, column, names) {
  if (kind === "checkbox") return value === true ? 1 : 0;
  if (isEmpty(value) || value.problem) return null;
  switch (kind) {
    case "option":
      return column.options.findIndex((o) => o.id === value);
    case "options":
      return Math.min(
        ...value.map((id) => column.options.findIndex((o) => o.id === id)),
      );
    case "date":
      return asDate(value.start).getTime();
    case "number":
      return value;
    case "people":
      return names.person(value[0]);
    case "rows":
    case "files":
      return names.file(value[0]);
    default:
      return resultText(value, names);
  }
}

/** Rows in the order people put them, or by `sorts`, the first counting most. Empty
    cells come last either way. */
export function sortRows(rows, sorts, world, databaseId) {
  const columns = world.databases.get(databaseId)?.columns ?? [];
  const by = (sorts ?? []).flatMap(({ column: id, down }) => {
    const column = columns.find((c) => c.id === id);
    return column
      ? [{ column, down, kind: world.kindOf(databaseId, column) }]
      : [];
  });
  if (by.length === 0) return rows;
  const keyed = rows.map((row, at) => ({
    row,
    at,
    keys: by.map(({ column, kind }) =>
      sortKey(world.value(row, column), kind, column, world.names),
    ),
  }));
  keyed.sort((a, b) => {
    for (const [i, { down }] of by.entries()) {
      const [x, y] = [a.keys[i], b.keys[i]];
      if (x === null && y === null) continue;
      if (x === null) return 1;
      if (y === null) return -1;
      const n = compareValues(x, y);
      if (n) return down ? -n : n;
    }
    return a.at - b.at;
  });
  return keyed.map((k) => k.row);
}

/** The group of rows that have nothing in the column. */
export const NOTHING = "";

/** How much of time goes in one group. */
export const DATE_GROUPS = ["day", "week", "month", "year"];

/** What rows can be grouped by. */
export const canGroupBy = (column) =>
  !["title", "files", "rollup", "counter"].includes(column.type);

/** The keys of the groups a row is in. Someone with two tags is in both. */
function keysOf(value, kind, column, { by, weekStart, names }) {
  if (kind === "checkbox") return [value === true ? "yes" : "no"];
  if (isEmpty(value) || value.problem) return [NOTHING];
  switch (kind) {
    case "option":
      return by === "group"
        ? [`group:${column.options.find((o) => o.id === value)?.group}`]
        : [value];
    case "options":
    case "people":
    case "rows":
      return value;
    case "date": {
      const day = dayOf(value.start);
      return [!by || by === "day" ? day : startOf(day, by, weekStart)];
    }
    case "number":
      return [String(value)];
    default:
      return [resultText(value, names)];
  }
}

/** Groups that exist without rows too, in their own order. */
function fixedKeys(kind, column, by) {
  if (kind === "checkbox") return ["no", "yes"];
  if (!column.options) return null;
  if (by === "group") return ["group:todo", "group:doing", "group:done"];
  return column.options.map((o) => o.id);
}

/**
 * Rows by what they have in a column.
 *
 * @param group `{ column, by }`, see views.mjs
 * @returns `{ key, rows }` for each, with the rows that have nothing first
 */
export function groupRows(rows, group, world, databaseId, weekStart = 1) {
  const column = world.columnOf(databaseId, group.column);
  if (!column) return null;
  const kind = world.kindOf(databaseId, column);
  const about = { by: group.by, weekStart, names: world.names };
  const byKey = new Map();
  for (const row of rows)
    for (const key of keysOf(world.value(row, column), kind, column, about)) {
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(row);
    }
  const say =
    { people: world.names.person, rows: world.names.file }[kind] ?? ((k) => k);
  const keys =
    fixedKeys(kind, column, group.by) ??
    [...byKey.keys()]
      .filter((k) => k !== NOTHING)
      .sort((a, b) =>
        say(a).localeCompare(say(b), undefined, { numeric: true }),
      );
  const all = kind === "checkbox" ? keys : [NOTHING, ...keys];
  return all.map((key) => ({ key, rows: byKey.get(key) ?? [] }));
}

/**
 * What a row gets when it is put in a group.
 *
 * @param from the group it came from, whose tag or person it loses
 * @returns undefined when that cannot be done, as for what a formula works out
 */
export function valueInGroup(column, key, now, from, by) {
  switch (column.type) {
    case "checkbox":
      return key === "yes";
    case "select":
      return key || null;
    case "status":
      if (!key.startsWith("group:")) return key || null;
      // One that is in the group already stays as it is.
      return (
        column.options.find(
          (o) => o.id === now && `group:${o.group}` === key,
        ) ?? column.options.find((o) => `group:${o.group}` === key)
      )?.id;
    case "multi":
    case "person":
    case "relation": {
      const rest = (now ?? []).filter((id) => id !== from && id !== key);
      return key ? (column.one ? [key] : [...rest, key]) : [];
    }
    case "date":
      if (!key) return null;
      if (!now?.start) return { start: key };
      if (by && by !== "day" && startOf(now.start, by) === key) return now;
      // What takes three days still does.
      return shiftDate(now, daysBetween(now.start, key));
    case "text":
    case "link":
    case "email":
    case "phone":
      return key || null;
    case "number":
      return key === "" ? null : Number(key);
    default:
      return undefined;
  }
}
