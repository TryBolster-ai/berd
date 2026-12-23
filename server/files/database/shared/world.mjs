import { KINDS } from "./columns.mjs";
import { dayText } from "./dates.mjs";
import { FormulaError } from "./formula/read.mjs";
import { formulaKind, runFormula } from "./formula/run.mjs";
import { resultText, valueText } from "./text.mjs";
import {
  isAmount,
  isPart,
  kindOfTotal,
  totalOf,
  totalText,
} from "./totals.mjs";
import { cleanValue } from "./values.mjs";

/* Everything a cell can depend on: the rows of its database and of those it is linked
   to. Works out formulas, rollups and links when someone asks for them, and remembers
   the answer. Made again whenever something changed. */

const CIRCLE = { problem: "This goes round in a circle" };

/**
 * @param databases by id, `{ columns, rows }`. Those this person may not see are left
 *   out, and links to them show nothing. A row is a file as the server describes it,
 *   with `props.values`
 * @param people gives the name of a person by id
 * @param files gives the name of a file by id
 * @param locale how the reader writes dates and numbers
 * @param allowance how much all formulas together may do. A browser has no limit, as
 *   it works out only what is on the screen, and keeps nobody else waiting
 */
export function createWorld({
  databases,
  people,
  files,
  locale = "en",
  now = new Date().toISOString(),
  allowance = Number.POSITIVE_INFINITY,
}) {
  const names = {
    person: people,
    file: files,
    locale,
    today: dayText(new Date(now)),
  };
  const left = { left: allowance };
  const known = new Map();
  const working = new Set();
  const rowIndex = new Map();

  const rowsById = (databaseId) => {
    let index = rowIndex.get(databaseId);
    if (!index) {
      index = new Map(databases.get(databaseId)?.rows.map((r) => [r.id, r]));
      rowIndex.set(databaseId, index);
    }
    return index;
  };
  const columnOf = (databaseId, id) =>
    databases.get(databaseId)?.columns.find((c) => c.id === id);

  /** For the column on the other side of a relation: who links to whom. */
  const linksInto = (column) => {
    const key = `links:${column.databaseId}:${column.mirrorOf}`;
    let links = known.get(key);
    if (links) return links;
    links = new Map();
    const from = columnOf(column.databaseId, column.mirrorOf);
    for (const row of from?.type === "relation"
      ? databases.get(column.databaseId).rows
      : [])
      for (const id of cleanValue(from, row.props?.values?.[from.id]) ?? [])
        links.set(id, [...(links.get(id) ?? []), row.id]);
    known.set(key, links);
    return links;
  };

  const linked = (row, column) => {
    const own = row.props?.values?.[column.id];
    // Nothing is kept in a mirror, so a value there is one that is being saved.
    if (column.mirrorOf && own === undefined)
      return linksInto(column).get(row.id) ?? null;
    const index = rowsById(column.databaseId);
    const found = (cleanValue(column, own) ?? []).filter((id) => index.has(id));
    return found.length ? found : null;
  };

  /** The column in the other database that a rollup is about. */
  const targetOf = (databaseId, column) => {
    const relation = columnOf(databaseId, column.relation);
    return relation?.type === "relation"
      ? columnOf(relation.databaseId, column.column)
      : undefined;
  };

  const rollup = (row, column) => {
    const relation = columnOf(row.parentId, column.relation);
    const target = targetOf(row.parentId, column);
    if (!target) return null;
    const index = rowsById(relation.databaseId);
    const values = (world.value(row, relation) ?? []).map((id) =>
      world.seen(index.get(id), target),
    );
    // Without links there is nothing to add up, which is not the same as 0.
    if (values.length === 0 && column.show === "sum") return null;
    return totalOf(values, column.show);
  };

  const formula = (row, column) =>
    runFormula(column.formula, {
      prop: (name) => {
        const other = byName(databases.get(row.parentId).columns, name);
        return other ? sound(world.seen(row, other)) : missing(name);
      },
      propOf: ({ row: id, in: databaseId }, name) => {
        const columns = databases.get(databaseId)?.columns ?? [];
        const target = rowsById(databaseId).get(id);
        const other = byName(columns, name);
        if (!other) return missing(name);
        return target ? sound(world.seen(target, other)) : null;
      },
      text: (value) => resultText(value, names),
      now,
      locale,
      allowance: left,
    });

  const worked = (row, column) => {
    const own = row.props?.values?.[column.id];
    switch (column.type) {
      case "title":
        return row.title || null;
      case "createdAt":
        return { start: row.createdAt };
      case "changedAt":
        return { start: row.updatedAt };
      case "createdBy":
        return [row.createdBy];
      case "changedBy":
        return [row.updatedBy];
      case "counter":
        return row.props?.number ?? null;
      case "relation":
        return linked(row, column);
      case "rollup":
        return rollup(row, column);
      case "formula":
        return formula(row, column);
      default:
        return cleanValue(column, own);
    }
  };

  const world = {
    names,
    now,
    databases,
    rowsById,
    columnOf,
    /** Whether formulas are empty because the allowance ran out. */
    ranOut: () => left.left < 0,

    /** What a cell holds, as values.mjs describes it. */
    value(row, column) {
      const key = `${row.id}:${column.id}`;
      if (known.has(key)) return known.get(key);
      if (working.has(key)) return CIRCLE;
      working.add(key);
      const value = worked(row, column);
      working.delete(key);
      // What was found halfway round a circle is not the answer for later.
      if (value !== CIRCLE) known.set(key, value);
      return value;
    },

    /** The same as formulas and totals see it: options by their name, and people and
        rows as something with a name. */
    seen(row, column) {
      const value = world.value(row, column);
      if (column.type === "checkbox") return value === true;
      if (value === null) return null;
      switch (column.type) {
        case "select":
        case "status":
          return column.options.find((o) => o.id === value)?.name ?? null;
        case "multi":
          return value.map(
            (id) => column.options.find((o) => o.id === id).name,
          );
        case "person":
        case "createdBy":
        case "changedBy":
          return value.map((person) => ({ person }));
        case "relation":
          return value.map((id) => ({ row: id, in: column.databaseId }));
        case "files":
          return value.map((id) => ({ row: id }));
        default:
          return value;
      }
    },

    text(row, column) {
      const value = world.value(row, column);
      if (column.type !== "rollup" || !value || value.problem)
        return valueText(column, value, names);
      return totalText(
        value,
        column.show,
        targetOf(row.parentId, column) && world.formatOf(row.parentId, column),
        names,
      );
    },

    /** How the numbers of a column are written. The sum of prices is a price too. */
    formatOf(databaseId, column, depth = 0) {
      const target =
        column.type === "rollup" && depth < 10 && targetOf(databaseId, column);
      if (!target) return { format: column.format, decimals: column.decimals };
      if (isPart(column.show)) return { format: "percent", decimals: 0 };
      return isAmount(column.show) || kindOfTotal(column.show) === "list"
        ? world.formatOf(
            columnOf(databaseId, column.relation).databaseId,
            target,
            depth + 1,
          )
        : { format: "comma", decimals: null };
    },

    /**
     * What a column holds, which decides how it is filtered, sorted and added up:
     * "text", "number", "date", "checkbox", "option", "options", "people", "files",
     * "rows" or "list".
     */
    kindOf(databaseId, column, depth = 0) {
      const kind = KINDS[column.type];
      if (kind) return kind;
      if (depth > 10) return "text";
      if (column.type === "rollup") return kindOfTotal(column.show);
      const found = formulaKind(column.formula, (name) => {
        const other = byName(databases.get(databaseId)?.columns ?? [], name);
        if (!other || other === column) return "any";
        const of = world.kindOf(databaseId, other, depth + 1);
        if (of === "option") return "text";
        return ["text", "number", "date", "checkbox"].includes(of)
          ? of
          : "list";
      });
      return found === "any" ? "text" : found;
    },
  };
  return world;
}

/** Formulas name columns of their own database by id, as "#k3j9x2ab". */
const byName = (columns, name) =>
  name.startsWith("#")
    ? columns.find((c) => `#${c.id}` === name)
    : (columns.find((c) => c.name === name) ??
      columns.find((c) => c.name.toLowerCase() === name.toLowerCase()));

/** What is wrong with one column is also what is wrong with those that use it. */
const sound = (value) => {
  if (value?.problem) throw new FormulaError(value.problem);
  return value;
};

const missing = (name) => {
  throw new FormulaError(
    name.startsWith("#")
      ? "A column in this formula was deleted"
      : `There is no column "${name}"`,
  );
};
