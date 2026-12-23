import { asDate, dayOf, daysBetween } from "./dates.mjs";
import { numberText } from "./numbers.mjs";
import { resultText } from "./text.mjs";
import { isEmpty } from "./values.mjs";

/* What can be said about a whole column: at the bottom of a table, and in a rollup
   about the rows a row is linked to. */

const COUNTS = [
  "count",
  "filled",
  "empty",
  "unique",
  "partFilled",
  "partEmpty",
];
const NUMBERS = ["sum", "average", "median", "min", "max", "range"];
const DATES = ["earliest", "latest", "span"];
const CHECKS = ["checked", "unchecked", "partChecked"];
const PARTS = ["partFilled", "partEmpty", "partChecked"];
export const isPart = (show) => PARTS.includes(show);
/** One in the unit of the column itself, such as dollars, and not a count. */
export const isAmount = (show) => NUMBERS.includes(show);

/** Those that make sense for what a column holds, see kindOf in world.mjs. */
export const totalsFor = (kind) => [
  ...COUNTS.filter((c) => kind !== "checkbox" || c === "count"),
  ...(kind === "number" ? NUMBERS : []),
  ...(kind === "date" ? DATES : []),
  ...(kind === "checkbox" ? CHECKS : []),
];
/** A rollup can also just show what is there. */
export const rollupsFor = (kind) => ["all", "distinct", ...totalsFor(kind)];

/** What a total is itself, so that a rollup can be sorted and filtered. */
export const kindOfTotal = (show) => {
  if (show === "all" || show === "distinct") return "list";
  return show === "earliest" || show === "latest" ? "date" : "number";
};

const flat = (values) =>
  values.flat().filter((v) => !isEmpty(v) && !v?.problem);
const key = (v) => (typeof v === "object" ? JSON.stringify(v) : v);
const middle = (sorted) => {
  const at = sorted.length / 2;
  return sorted.length % 2
    ? sorted[Math.floor(at)]
    : (sorted[at - 1] + sorted[at]) / 2;
};
const add = (list) => list.reduce((a, b) => a + b, 0);

/**
 * @param values one for each row, as formulas see them
 * @returns null when there is nothing to say, such as the average of no numbers
 */
export function totalOf(values, show) {
  const n = values.length;
  const part = (count) => (n ? count / n : null);
  const filled = () => values.filter((v) => !isEmpty(v)).length;
  const ticked = () => values.filter((v) => v === true).length;
  switch (show) {
    case "all":
      return flat(values);
    case "distinct":
      return [...new Map(flat(values).map((v) => [key(v), v])).values()];
    case "count":
      return n;
    case "filled":
      return filled();
    case "empty":
      return n - filled();
    case "unique":
      return new Set(flat(values).map(key)).size;
    case "partFilled":
      return part(filled());
    case "partEmpty":
      return part(n - filled());
    case "checked":
      return ticked();
    case "unchecked":
      return n - ticked();
    case "partChecked":
      return part(ticked());
  }
  const list = flat(values);
  if (DATES.includes(show))
    return ofDates(
      list.filter((v) => v.start),
      show,
    );
  const numbers = list
    .filter((v) => typeof v === "number")
    .sort((a, b) => a - b);
  if (numbers.length === 0) return show === "sum" ? 0 : null;
  switch (show) {
    case "sum":
      return add(numbers);
    case "average":
      return add(numbers) / numbers.length;
    case "median":
      return middle(numbers);
    case "min":
      return numbers[0];
    case "max":
      return numbers.at(-1);
    case "range":
      return numbers.at(-1) - numbers[0];
    default:
      return null;
  }
}

function ofDates(dates, show) {
  if (dates.length === 0) return null;
  const starts = dates.map((d) => d.start);
  const ends = dates.map((d) => d.end ?? d.start);
  const by = (a, b) => asDate(a) - asDate(b);
  const [first] = starts.sort(by);
  const last = ends.sort(by).at(-1);
  if (show === "earliest") return { start: first };
  if (show === "latest") return { start: last };
  return daysBetween(dayOf(first), dayOf(last));
}

/** A total as people read it, in the format of its column where that fits. */
export function totalText(value, show, column, names) {
  if (value === null) return "";
  if (isPart(show))
    return numberText(value, { format: "percent", decimals: 0 }, names.locale);
  if (isAmount(show))
    return numberText(
      value,
      { ...column, decimals: column?.decimals ?? null },
      names.locale,
    );
  if (show === "span") return `${value} ${value === 1 ? "day" : "days"}`;
  if (typeof value === "number")
    return numberText(value, { format: "comma" }, names.locale);
  return resultText(value, names, column);
}
