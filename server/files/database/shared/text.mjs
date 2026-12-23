import { line, nextColor, newId } from "./columns.mjs";
import { dateText, readDate } from "./dates.mjs";
import { numberText, readNumber } from "./numbers.mjs";
import { cleanValue } from "./values.mjs";

/* Cells as words: for search, agents, CSV files and copying to a spreadsheet. */

const YES = ["true", "yes", "y", "x", "1", "on", "checked", "✓", "✔", "☑"];
const NO = ["false", "no", "n", "0", "off", "unchecked", "☐"];
export const readCheck = (text) => {
  const word = String(text).trim().toLowerCase();
  if (YES.includes(word)) return true;
  return NO.includes(word) || word === "" ? false : null;
};

/** Names that have a comma themselves are put in quotes. */
export const joinNames = (names) =>
  names
    .map((n) => (/[,"]/.test(n) ? `"${n.replace(/"/g, '""')}"` : n))
    .join(", ");
export function splitNames(text) {
  const out = [];
  for (const [, quoted, bare] of String(text).matchAll(
    /"((?:[^"]|"")*)"|([^,\n;]+)/g,
  )) {
    const name = (quoted?.replace(/""/g, '"') ?? bare).trim();
    if (name) out.push(name);
  }
  return out;
}

/**
 * A cell as text.
 *
 * @param value as valueOf in world.mjs gives it
 * @param names `person(id)` and `file(id)` give their names, and `locale` is how the
 *   reader writes dates and numbers
 */
export function valueText(column, value, names) {
  if (value === null || value === undefined) return "";
  const { locale = "en", today } = names;
  switch (column.type) {
    case "number":
      return numberText(value, column, locale);
    case "counter":
      return value ? `${column.prefix ? `${column.prefix}-` : ""}${value}` : "";
    case "checkbox":
      return value ? "Yes" : "No";
    case "select":
    case "status":
      return column.options.find((o) => o.id === value)?.name ?? "";
    case "multi":
      return joinNames(
        value
          .map((id) => column.options.find((o) => o.id === id)?.name)
          .filter(Boolean),
      );
    case "date":
    case "createdAt":
    case "changedAt":
      return dateText(value, { format: column.dateFormat, locale, today });
    case "person":
    case "createdBy":
    case "changedBy":
      return joinNames(value.map(names.person));
    case "files":
    case "relation":
      // One this person may not see has no name.
      return joinNames(value.map(names.file).filter(Boolean));
    case "rollup":
    case "formula":
      return resultText(value, names, column);
    default:
      return String(value);
  }
}

/** The result of a formula or a rollup, which can be anything. */
export function resultText(value, names, column = {}) {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value))
    return joinNames(
      value.map((v) => resultText(v, names, column)).filter(Boolean),
    );
  if (typeof value === "number") return numberText(value, column, names.locale);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value;
  if (value.problem) return "";
  if (value.start)
    return dateText(value, { locale: names.locale, today: names.today });
  if (value.person) return names.person(value.person);
  if (value.row) return names.file(value.row);
  return "";
}

/**
 * Reads what someone pasted or typed for a cell.
 *
 * @param find `person(name)` and `row(databaseId, name)` give an id or null
 * @returns `{ value }`, with the `options` it needs that are not there yet, or null
 *   when the text means nothing in this column
 */
export function readText(column, text, find) {
  const words = String(text ?? "").trim();
  if (!words) return { value: null };
  const some = (value) => (value === null ? null : { value });
  switch (column.type) {
    case "title":
      return { value: line(words, 300) };
    case "text":
    case "link":
    case "email":
    case "phone":
      return { value: cleanValue(column, String(text)) };
    case "number":
      return some(readNumber(words));
    case "checkbox": {
      const on = readCheck(words);
      return on === null ? null : { value: on || null };
    }
    case "date":
      return some(readDate(words, find));
    case "select":
    case "status":
      return withOptions(column, [words], (ids) => ids[0]);
    case "multi":
      return withOptions(column, splitNames(words), (ids) => ids);
    case "person": {
      const found = splitNames(words).map(find.person).filter(Boolean);
      return found.length ? { value: [...new Set(found)] } : null;
    }
    case "relation": {
      const found = splitNames(words)
        .map((name) => find.row(column.databaseId, name))
        .filter(Boolean);
      return found.length
        ? { value: cleanValue(column, [...new Set(found)]) }
        : null;
    }
    default:
      return null;
  }
}

/** Finds options by name and makes the ones that are missing. */
function withOptions(column, names, pack) {
  const options = [];
  const ids = names.map((name) => {
    const known = [...column.options, ...options].find(
      (o) => o.name.toLowerCase() === name.toLowerCase(),
    );
    if (known) return known.id;
    const made = {
      id: newId(),
      name: name.slice(0, 200),
      color: nextColor([...column.options, ...options]),
      ...(column.type === "status" && { group: "todo" }),
    };
    options.push(made);
    return made.id;
  });
  const value = pack([...new Set(ids)]);
  return options.length ? { value, options } : { value };
}
