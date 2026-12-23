import { isOption } from "./columns.mjs";
import { cleanDate } from "./dates.mjs";

/* What is kept in one cell. An empty cell is null and takes no room in the row.

     text, link, email, phone   "words"
     number                     12.5
     checkbox                   true
     select, status             the id of an option
     multi                      ids of options
     date                       { start, end? }, see dates.mjs
     person                     ids of people
     files, relation            ids of files, which rows are too  */

const MAX_TEXT = 20_000;
const MAX_LINE = 2_000;
const MAX_LIST = 1_000;

const ids = (value, keep = () => true) => {
  const list = (Array.isArray(value) ? value : [value]).filter(
    (id) => typeof id === "string" && id && id.length <= 200 && keep(id),
  );
  return list.length ? [...new Set(list)].slice(0, MAX_LIST) : null;
};

/** Filled in when a row is made from a template, by who makes it and when. */
export const ME = "me";
export const TODAY = "today";

/**
 * The value as this column keeps it, or null when it is empty or means nothing here.
 * Used before saving and also when reading, because the column may have changed since:
 * an option that was deleted is gone from every cell without touching the rows.
 */
export function cleanValue(column, value) {
  if (value === null || value === undefined || value === "") return null;
  switch (column.type) {
    case "text":
      return typeof value === "string" ? value.slice(0, MAX_TEXT) : null;
    case "link":
    case "email":
    case "phone":
      return typeof value === "string"
        ? value.trim().slice(0, MAX_LINE) || null
        : null;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    case "checkbox":
      return value === true ? true : null;
    case "select":
    case "status":
      return isOption(column, value) ? value : null;
    case "multi":
      return ids(value, (id) => isOption(column, id));
    case "date":
      return value.start === TODAY ? { start: TODAY } : cleanDate(value);
    case "person":
    case "files":
      return ids(value);
    case "relation": {
      const list = ids(value);
      return list && column.one ? list.slice(-1) : list;
    }
    default:
      return null;
  }
}

/** What does not fit in one cell any more, or null. It used to be cut off without a
    word. */
function tooMuch({ type, name }, value) {
  const most = type === "text" ? MAX_TEXT : MAX_LINE;
  if (typeof value === "string" && value.trim().length > most)
    return `"${name}" can hold ${most.toLocaleString("en")} letters, and that is more`;
  if (Array.isArray(value) && new Set(value).size > MAX_LIST)
    return `"${name}" can hold ${MAX_LIST.toLocaleString("en")} in one cell, and that is more`;
  return null;
}

/** Why a value that someone sent cannot be kept, or null when it can. An empty one
    always can. */
export function wrongValue(column, value) {
  if (value === null || value === undefined || value === "") return null;
  if (Array.isArray(value) && value.length === 0) return null;
  const more = tooMuch(column, value);
  if (more) return more;
  if (column.type === "checkbox")
    return typeof value === "boolean" ? null : "A checkbox is on or off";
  if (cleanValue(column, value) !== null) return null;
  return (
    {
      number: `"${column.name}" needs a number`,
      date: `"${column.name}" needs a date`,
      select: `"${column.name}" has no such option`,
      status: `"${column.name}" has no such option`,
      multi: `"${column.name}" has no such option`,
    }[column.type] ?? `That does not fit "${column.name}"`
  );
}

/** What a template fills in, once it is used. */
export function fillIn(columns, values, { me, today }) {
  const out = {};
  for (const [id, value] of Object.entries(values ?? {})) {
    const type = columns.find((c) => c.id === id)?.type;
    if (type === "person" && Array.isArray(value))
      out[id] = [...new Set(value.map((p) => (p === ME ? me : p)))];
    else if (type === "date" && value?.start === TODAY)
      out[id] = { start: today };
    else out[id] = value;
  }
  return out;
}

const isEmptyList = (value) => Array.isArray(value) && value.length === 0;
/** An unticked box is not empty: it says no. */
export const isEmpty = (value) =>
  value === null || value === undefined || value === "" || isEmptyList(value);
