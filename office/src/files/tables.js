/* Text with commas in it, which programs write in different ways: with semicolons where
   a comma is part of a number, with tabs, and in the character set of an old computer.
   Nothing in the file says which, so this looks at its first rows. */

const LOOKED_AT = 50;
const COMMA = ",";
const SEPARATORS = [COMMA, ";", "\t", "|"];
/** Excel's own way to say it, in a line of its own at the top. */
const SAID = /^sep=(.)\r?\n/i;

function decode(bytes) {
  // "Unicode text" from Excel.
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel on Windows wrote this for a long time.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Values in quotes can have anything in them, also a new line, and "" for one quote.
    @param most stops after so many rows
    @returns rows of texts. `quoted` on a row has the places of the values in quotes */
export function rowsOf(text, separator, most = Number.POSITIVE_INFINITY) {
  const rows = [];
  let row = [];
  let quoted = new Set();
  let at = 0;
  while (at < text.length && rows.length < most) {
    let value = "";
    if (text[at] === '"') {
      quoted.add(row.length);
      for (;;) {
        const end = text.indexOf('"', at + 1);
        value += text.slice(at + 1, end < 0 ? text.length : end);
        at = end < 0 ? text.length : end + 1;
        if (text[at] !== '"') break;
        value += '"';
      }
    }
    // Also what follows a closing quote, which should not be there.
    const from = at;
    while (at < text.length && text[at] !== separator && !isEnd(text[at])) at++;
    row.push(value + text.slice(from, at));
    if (text[at] === separator) {
      at++;
      if (at < text.length && !isEnd(text[at])) continue;
      row.push("");
    }
    if (text[at] === "\r" && text[at + 1] === "\n") at++;
    at++;
    rows.push(Object.assign(row, { quoted }));
    row = [];
    quoted = new Set();
  }
  return rows;
}
const isEnd = (char) => char === "\n" || char === "\r";

/** The one that cuts the first rows into the same number of values, and into the most. */
function separatorIn(text) {
  let best = { separator: null, score: 0 };
  for (const separator of SEPARATORS) {
    const sizes = rowsOf(text, separator, LOOKED_AT)
      // An empty line at the end, or between two tables.
      .filter((row) => row.length > 1 || row[0] !== "")
      .map((row) => row.length);
    const times = new Map();
    for (const size of sizes) times.set(size, (times.get(size) ?? 0) + 1);
    const [size, count] = [...times].sort((a, b) => b[1] - a[1])[0] ?? [1, 0];
    if (size < 2) continue;
    const score = (count / sizes.length) * 100 + Math.min(size, 50) / 100;
    if (score > best.score) best = { separator, score };
  }
  return best.separator;
}

/** @returns {{rows, separator}} the values as they are written */
export function readTable(bytes, ext) {
  const text = decode(bytes).replace(/^\uFEFF/, "");
  const [line, said] = SAID.exec(text) ?? ["", null];
  const table = text.slice(line.length);
  const separator =
    said ?? separatorIn(table) ?? (ext === "tsv" ? "\t" : COMMA);
  return { rows: rowsOf(table, separator), separator };
}
