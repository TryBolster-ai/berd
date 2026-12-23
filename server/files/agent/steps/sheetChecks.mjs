/* What is wrong with a step for a spreadsheet, as far as one can tell without the file.
   The model hears of it at once and tries again. What the editor refuses, the person has
   to ask for once more, so as much as possible is caught here.

   Every check gets a step whose fields have the right types, and returns what is wrong in
   words, or null. The limits are Excel's: a file that goes beyond them opens there with a
   warning that it is damaged. */

export const ALIGN = ["left", "center", "right"];
export const VALIGN = ["top", "middle", "bottom"];
export const BORDERS = [
  "all",
  "outside",
  "top",
  "bottom",
  "left",
  "right",
  "none",
];
export const CHARTS = [
  "column",
  "stacked column",
  "bar",
  "stacked bar",
  "line",
  "area",
  "stacked area",
  "pie",
  "doughnut",
  "scatter",
  "column and line",
];
export const RULES = [
  ">",
  ">=",
  "<",
  "<=",
  "=",
  "<>",
  "between",
  "contains",
  "does not contain",
  "starts with",
  "empty",
  "error",
  "duplicate",
  "top",
  "bottom",
  "above average",
  "formula",
  "color scale",
  "bars",
];
export const KINDS = ["list", "number", "whole number", "date", "anything"];

/** Columns in letters, rows in points. */
const WIDEST = 255;
export const HIGHEST = 409;
/** More would fill the screen, and nobody could scroll to the rest. */
export const MOST_FROZEN = 30;
/** Somebody who wants more rows writes below the last one. A million would push what is
    there over the edge of the sheet. */
export const MOST_INSERTED = 10_000;
const LAST_ROW = 1_048_576;
const LONGEST_TEXT = 32_767;
/** Of a list that stands in the rule and not in cells. */
const LONGEST_LIST = 255;

/** Functions of Google Sheets and of the newest Excel that models like to use. The editor
    does not have them, and the cell would show #NAME?. */
const UNKNOWN =
  /\b(LET|LAMBDA|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY|ARRAYFORMULA|ARRAY_CONSTRAIN|QUERY|SPARKLINE|SPLIT|JOIN|FLATTEN|SORTN|GROUPBY|PIVOTBY|PERCENTOF|COUNTUNIQUE|COUNTUNIQUEIFS|REGEXMATCH|GOOGLEFINANCE|GOOGLETRANSLATE|IMPORT(?:DATA|FEED|HTML|XML)|IMAGE|STOCKHISTORY|WEBSERVICE|TO_DATE|TO_TEXT|ISDATE|ISEMAIL|ISURL)\s*\(/i;

/** "$1,200" or "1,200.50". Texts stay texts, so a column of these adds up to 0. */
const LIKE_MONEY = /^[-+(]?\s?([$€£]\s?\d[\d,]*|\d{1,3}(,\d{3})+)(\.\d+)?\)?$/;

const CELL = /^\$?[A-Z]{1,3}\$?[1-9]\d*$/i;
const CELLS = /^\$?[A-Z]{1,3}\$?[1-9]\d*(:\$?[A-Z]{1,3}\$?[1-9]\d*)?$/i;
const ROWS = /^[1-9]\d*:[1-9]\d*$/;
const COLUMNS = /^[A-Z]{1,3}:[A-Z]{1,3}$/i;

const isPlace = (text) =>
  (CELLS.test(text) || ROWS.test(text) || COLUMNS.test(text)) &&
  (text.match(/\d+/g) ?? []).every((row) => Number(row) <= LAST_ROW);

const isValue = (v) => v === null || typeof v !== "object";
/** What is wrong with the first of these that does not fit in a cell. */
const wrongAmong = (values) => {
  for (const value of values) {
    if (typeof value !== "string") continue;
    if (value.length > LONGEST_TEXT)
      return `a cell takes at most ${LONGEST_TEXT} letters`;
    const [, name] = value.startsWith("=")
      ? (UNKNOWN.exec(value.replace(/"[^"]*"/g, "")) ?? [])
      : [];
    if (LIKE_MONEY.test(value))
      return `"${value}" would be a text that does not add up. Write only the number and give the cells a format, or put an apostrophe in front`;
    if (name) return `there is no function ${name.toUpperCase()} here`;
  }
  return null;
};

/** Goes through several checks, and gives what the first one finds. */
export const all =
  (...checks) =>
  (step) =>
    checks.map((check) => check(step)).find(Boolean) ?? null;

/** @param known the words a field takes, whatever their letters */
export const oneOf = (name, known) => (step) =>
  step[name] === undefined || known.includes(step[name].toLowerCase())
    ? null
    : `"${name}" should be one of ${known.join(", ")}`;

export const colorsIn =
  (...names) =>
  (step) => {
    const wrong = names.find(
      (name) =>
        step[name] !== undefined &&
        !/^#?[\da-f]{6}$/i.test(step[name]) &&
        !(name === "fill" && step[name] === "none"),
    );
    return wrong ? `"${wrong}" should be a colour such as "#fff3e2"` : null;
  };

/** @param isWhole only 1, 2, 3 and so on */
export const between = (name, from, to, isWhole) => (step) => {
  const value = step[name];
  if (typeof value !== "number") return null;
  const isRight =
    value >= from && value <= to && (!isWhole || Number.isInteger(value));
  return isRight
    ? null
    : `"${name}" should be a${isWhole ? " whole" : ""} number from ${from} to ${to}`;
};

export const placesIn =
  (...names) =>
  (step) => {
    const wrong = names.find(
      (name) => step[name] !== undefined && !isPlace(step[name]),
    );
    return wrong
      ? `"${wrong}" should be cells such as "B2:D9", without the sheet`
      : null;
  };

export const aCell = (name) => (step) =>
  CELL.test(step[name]) && isPlace(step[name])
    ? null
    : `"${name}" should be one cell such as "A1"`;

/** @param most how many at once */
export const linesIn =
  (most = Number.POSITIVE_INFINITY) =>
  ({ range }) => {
    if (!isPlace(range) || CELLS.test(range))
      return `"range" should be rows like "5:6" or columns like "C:D"`;
    const [from, to] = range.split(":").map(Number);
    return Math.abs(to - from) >= most
      ? `"range" has too many rows, at most ${most} at once`
      : null;
  };

export const sizeOfLines = (step) =>
  typeof step.size === "string" && step.size !== "fit"
    ? `"size" should be a number or "fit"`
    : between("size", 0, ROWS.test(step.range) ? HIGHEST : WIDEST)(step);

export const sortColumns = ({ by }) =>
  by.length > 0 &&
  by.length <= 3 &&
  by.every((key) => COLUMNS.test(`${key?.column}:${key?.column}`))
    ? null
    : `"by" should be one to three columns, such as [{"column": "B"}]`;

export const rowsOfValues = ({ rows }) => {
  const isRows =
    rows.length > 0 &&
    rows.every((row) => Array.isArray(row) && row.every(isValue));
  if (!isRows) return `"rows" should be a list of rows, each a list of values`;
  return wrongAmong(rows.flat());
};

export const cellsOfValues = ({ cells }) => {
  const wrong = Object.keys(cells).find((name) => !isPlace(name));
  if (wrong !== undefined)
    return `"${wrong}" is not a cell such as "B2", without the sheet`;
  const values = Object.values(cells);
  if (!values.every(isValue)) return "each cell gets one value";
  return wrongAmong(values);
};

/** Letters without quotes stand for parts of a day, or for nothing: "0 SF" shows 12 as
    "12 0F", and Excel calls the file damaged. */
export const formatOfNumbers = ({ format }) => {
  if (format === undefined) return null;
  const bare = format
    .replace(/"[^"]*"|\\.|_.|\*.|\[[^\]"]*\]/g, "")
    .replace(/General|AM\/PM|A\/P|E[+-]|s\.0+/gi, "");
  const isWrong =
    /["[\]]|[^\P{L}dhmsy]/iu.test(bare) ||
    (/[0#?]/.test(bare) && /\p{L}/u.test(bare));
  return isWrong
    ? `"format" needs quotes around words, such as '#,##0 "SF"'`
    : null;
};

export const listFits = ({ list = [] }) =>
  list.join(",").length <= LONGEST_LIST
    ? null
    : `"list" is too long. Put the values in cells and name those, like ["Lists!A2:A90"]`;
