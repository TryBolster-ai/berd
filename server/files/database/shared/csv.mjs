import { guessDayFirst, readDate } from "./dates.mjs";
import { readNumber } from "./numbers.mjs";
import { readCheck, splitNames } from "./text.mjs";

/* CSV files, and what spreadsheets put on the clipboard, which is the same with tabs. */

/** Rows of cells. Reads quotes, commas and line breaks in quotes, and both kinds of
    line ends. */
export function readCsv(text, separator = guessSeparator(text)) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  // Excel starts its files with an invisible mark.
  const source = String(text ?? "").replace(/^\ufeff/, "");
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') {
        cell += c;
        i += 1;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === separator) endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && source[i + 1] === "\n") i += 1;
      endRow();
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

/** The sign that is in the first line most often, outside quotes. */
function guessSeparator(text) {
  const first = String(text ?? "")
    .replace(/"(?:[^"]|"")*"/g, "")
    .split(/\r?\n/, 1)[0];
  const count = (sign) => first.split(sign).length;
  return [",", ";", "\t", "|"].reduce((a, b) => (count(b) > count(a) ? b : a));
}

/**
 * @param safe for files that a spreadsheet program opens: a cell that starts like a
 *   formula gets a ' in front, so that nothing someone typed here runs there
 */
export const writeCsv = (rows, { separator = ",", safe = false } = {}) =>
  rows
    .map((row) =>
      row
        .map((value) => {
          const cell = String(value ?? "");
          const said =
            safe && /^[=@\t\r]|^[-+](?![\d.,\s]*%?$)/.test(cell)
              ? `'${cell}`
              : cell;
          return said.includes(separator) || /["\r\n]/.test(said)
            ? `"${said.replace(/"/g, '""')}"`
            : said;
        })
        .join(separator),
    )
    .join("\r\n");

const isLink = (t) => /^(https?:\/\/|www\.)\S+$/i.test(t);
const isEmail = (t) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);
const isPhone = (t) => /^\+?[\d\s().-]{7,20}$/.test(t) && /[\s().+-]/.test(t);
const CHECKS = /^(true|false|yes|no|☐|☑|✓)$/i;

/**
 * What a column of texts most likely is. Every cell that says something has to fit, so
 * that nothing is lost. "text" when nothing else does.
 */
export function guessType(cells, { dayFirst } = {}) {
  const said = cells.map((c) => String(c ?? "").trim()).filter(Boolean);
  if (said.length === 0) return { type: "text" };
  const all = (test) => said.every(test);
  if (all((t) => CHECKS.test(t) && readCheck(t) !== null))
    return { type: "checkbox" };
  if (all((t) => readNumber(t) !== null)) {
    // "007" and long numbers without a sign are codes, and would lose something.
    if (said.some((t) => /^0\d/.test(t) || /^\d{12,}$/.test(t)))
      return { type: "text" };
    return { type: "number", format: guessFormat(said) };
  }
  const order = guessDayFirst(said, dayFirst);
  if (all((t) => /\d/.test(t) && readDate(t, { dayFirst: order })))
    return { type: "date", dayFirst: order };
  if (all(isEmail)) return { type: "email" };
  if (all(isLink)) return { type: "link" };
  if (all(isPhone)) return { type: "phone" };
  const short = all((t) => t.length <= 60);
  const different = new Set(said).size;
  // A word that comes back again and again is a choice.
  if (
    short &&
    different <= 30 &&
    said.length >= 4 &&
    different <= said.length / 2
  )
    return { type: "select" };
  const lists = said.map(splitNames);
  const words = new Set(lists.flat());
  if (
    said.length >= 4 &&
    lists.some((l) => l.length > 1) &&
    lists.flat().every((t) => t.length <= 30) &&
    words.size <= 30 &&
    words.size <= lists.flat().length / 2
  )
    return { type: "multi" };
  return { type: "text" };
}

const SIGNS = { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR" };
function guessFormat(said) {
  if (said.every((t) => t.endsWith("%"))) return "percent";
  for (const [sign, format] of Object.entries(SIGNS))
    if (said.every((t) => t.includes(sign))) return format;
  return said.some(
    (t) => /\d[,.]\d{3}(?!\d)/.test(t) && /\d{4}/.test(t.replace(/[,.]/g, "")),
  )
    ? "comma"
    : "plain";
}

/**
 * The columns a new database needs for a table of texts.
 *
 * @param rows the first is their names, unless `names` is false
 * @returns the `columns`, the first of which is the name of the rows, and the `body`
 */
export function planImport(rows, { names = true, dayFirst } = {}) {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const head = names ? (rows[0] ?? []) : [];
  const body = (names ? rows.slice(1) : rows).filter((r) =>
    r.some((c) => String(c ?? "").trim()),
  );
  const columns = Array.from({ length: width }, (_, i) => ({
    name:
      String(head[i] ?? "").trim() || (i === 0 ? "Name" : `Column ${i + 1}`),
    ...(i === 0
      ? { type: "title" }
      : guessType(
          body.map((r) => r[i]),
          { dayFirst },
        )),
  }));
  return { columns, body };
}
