/* What a column of a database can be. The server and the browser both use this folder:
   the server decides what is kept, and the browser shows the same thing before the
   server has answered. */

const LETTERS = "0123456789abcdefghijklmnopqrstuvwxyz";
/** Eight letters, enough within one database. */
export const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(8))]
    .map((n) => LETTERS[n % LETTERS.length])
    .join("");

/** Every database has this one. It is the name of the row's page. */
export const TITLE = "title";

export const COLUMN_TYPES = [
  "title",
  "text",
  "number",
  "select",
  "multi",
  "status",
  "date",
  "person",
  "checkbox",
  "link",
  "email",
  "phone",
  "files",
  "relation",
  "rollup",
  "formula",
  "createdAt",
  "createdBy",
  "changedAt",
  "changedBy",
  "counter",
];

/** Worked out by HQ and never typed. */
const COMPUTED = new Set([
  "rollup",
  "formula",
  "createdAt",
  "createdBy",
  "changedAt",
  "changedBy",
  "counter",
]);
export const isComputed = (column) => COMPUTED.has(column.type);
export const hasOptions = (column) =>
  ["select", "multi", "status"].includes(column.type);

/** What a cell of each type holds, which decides how it is filtered, sorted and added
    up. A rollup and a formula hold whatever they work out, see kindOf in world.mjs. */
export const KINDS = {
  title: "text",
  text: "text",
  link: "text",
  email: "text",
  phone: "text",
  number: "number",
  counter: "number",
  checkbox: "checkbox",
  select: "option",
  status: "option",
  multi: "options",
  date: "date",
  createdAt: "date",
  changedAt: "date",
  person: "people",
  createdBy: "people",
  changedBy: "people",
  files: "files",
  relation: "rows",
};

/** The same names as the colours of a page. */
export const OPTION_COLORS = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
];
export const STATUS_GROUPS = ["todo", "doing", "done"];

export const NUMBER_FORMATS = [
  "plain",
  "comma",
  "percent",
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "JPY",
  "CNY",
  "INR",
  "CHF",
  "SEK",
  "BRL",
  "MXN",
];
export const DATE_FORMATS = ["short", "full", "numbers", "relative"];

const MAX_OPTIONS = 1_000;
const MAX_FORMULA = 10_000;

export const line = (value, longest = 200) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, longest);

/** The name of a row. As long as that of any other file may be. */
export const cleanTitle = (title) => line(title, 300);

const oneOf = (list, value, otherwise) =>
  list.includes(value) ? value : otherwise;

export function cleanOption(input, used = []) {
  const name = line(input?.name);
  if (!name) throw new Error("Give the option a name");
  return {
    id: line(input.id, 40) || newId(),
    name,
    color: oneOf(OPTION_COLORS, input.color, nextColor(used)),
    ...(STATUS_GROUPS.includes(input.group) && { group: input.group }),
  };
}

/** The first colour that is not taken, so that neighbours differ. */
export const nextColor = (options) =>
  OPTION_COLORS.find((c) => !options.some((o) => o.color === c)) ??
  OPTION_COLORS[options.length % OPTION_COLORS.length];

const cleanOptions = (list) => {
  const out = [];
  for (const option of Array.isArray(list) ? list.slice(0, MAX_OPTIONS) : [])
    if (!out.some((o) => o.id === option?.id))
      out.push(cleanOption(option, out));
  return out;
};

export const startingStatuses = () => [
  { id: "todo", name: "To do", color: "gray", group: "todo" },
  { id: "doing", name: "In progress", color: "blue", group: "doing" },
  { id: "done", name: "Done", color: "green", group: "done" },
];

const dates = (c) => ({
  dateFormat: oneOf(DATE_FORMATS, c.dateFormat, "short"),
});
const numberFormat = (c, start) => ({
  format: oneOf(NUMBER_FORMATS, c.format, start),
  decimals: Number.isInteger(c.decimals)
    ? Math.min(6, Math.max(0, c.decimals))
    : null,
});
/** What each type keeps besides its name. */
const SETTINGS = {
  number: (c) => ({
    ...numberFormat(c, "plain"),
    show: oneOf(["number", "bar"], c.show, "number"),
    /** What a full bar stands for. */
    of: Number(c.of) > 0 ? Number(c.of) : 100,
  }),
  select: (c) => ({ options: cleanOptions(c.options) }),
  multi: (c) => ({ options: cleanOptions(c.options) }),
  status: (c) => ({
    options: (c.options?.length
      ? cleanOptions(c.options)
      : startingStatuses()
    ).map((o) => ({ ...o, group: o.group ?? "todo" })),
  }),
  date: dates,
  createdAt: dates,
  changedAt: dates,
  relation: (c) => ({
    databaseId: line(c.databaseId, 80),
    /** At most one row. */
    one: Boolean(c.one),
    /** The column on the other side that shows these links from there. */
    mirror: line(c.mirror, 40) || null,
    /** Set on that column: the links are kept in this column of the other database,
        so that the two sides can never say different things. */
    mirrorOf: line(c.mirrorOf, 40) || null,
  }),
  rollup: (c) => ({
    relation: line(c.relation, 40) || null,
    column: line(c.column, 40) || null,
    show: line(c.show, 40) || "all",
  }),
  formula: (c) => ({
    formula: String(c.formula ?? "").slice(0, MAX_FORMULA),
    ...numberFormat(c, "comma"),
  }),
  counter: (c) => ({ prefix: line(c.prefix, 12) }),
};

/** A column as it is kept, with only the settings its type knows. */
export function cleanColumn(input) {
  const type = input?.type;
  if (!COLUMN_TYPES.includes(type))
    throw new Error("HQ does not know that kind of column");
  const hint = String(input.hint ?? "")
    .trim()
    .slice(0, 500);
  return {
    id: line(input.id, 40) || newId(),
    name: line(input.name) || "Untitled",
    type,
    ...(hint && { hint }),
    ...SETTINGS[type]?.(input),
  };
}

export const isOption = (column, id) =>
  Boolean(column.options?.some((o) => o.id === id));

/** "Status 2" when there is a "Status" already, as agents and formulas tell columns
    apart by their names. */
export function freeName(columns, name, ownId) {
  const taken = new Set(
    columns.filter((c) => c.id !== ownId).map((c) => c.name.toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`.toLowerCase())) n += 1;
  return `${name} ${n}`;
}
