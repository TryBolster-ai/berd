import { dayIn, numberIn, orderOf } from "./values.js";
import { pack, writeZip } from "./zip.js";

/* A spreadsheet file with the rows of a text table in it, see tables.js. The converter
   can make one too, but it reads every value as if somebody typed it: 0041 became 41 and
   long numbers lost their last digits.

   Text that begins with = stays text. A table comes from somewhere else, and a formula
   in it could be somebody's trick. */

const NAMES =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const LINKS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** Which look of `styles` a cell has. */
const [PLAIN, DAY, TIME, TEXT] = [0, 1, 2, 3];
const LONGEST = 32_767;
const [MOST_ROWS, MOST_COLUMNS] = [1_048_576, 16_384];
const [NARROW, WIDE] = [8, 48];

const escaped = (text) =>
  text
    .slice(0, LONGEST)
    // XML has no place for these.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const letters = (index) =>
  (index >= 26 ? letters(Math.floor(index / 26) - 1) : "") +
  String.fromCharCode(65 + (index % 26));

const styles = `${HEAD}<styleSheet ${NAMES}><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function relations(list) {
  const items = list.map(
    ([type, target], i) =>
      `<Relationship Id="rId${i + 1}" Type="${LINKS}/${type}" Target="${target}"/>`,
  );
  return `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join("")}</Relationships>`;
}

/** @param rows of texts, see tables.js
    @param isComma whether numbers are written like 1.234,50
    @returns the bytes of an xlsx file */
export async function sheetFile(rows, isComma) {
  const wide = rows.reduce((most, row) => Math.max(most, row.length), 0);
  if (rows.length > MOST_ROWS || wide > MOST_COLUMNS)
    throw new Error("The table is too large for a sheet");
  const orders = Array.from({ length: wide }, (_, c) =>
    orderOf(rows.map((row) => row[c] ?? "")),
  );
  const texts = new Map();
  const widths = new Array(wide).fill(NARROW);

  const cell = (value, r, c) => {
    if (value === "") return "";
    widths[c] = Math.min(WIDE, Math.max(widths[c], value.length + 2));
    const at = `${letters(c)}${r + 1}`;
    const number = numberIn(value.trim(), isComma);
    if (number !== null) return `<c r="${at}"><v>${number}</v></c>`;
    const day = dayIn(value.trim(), orders[c]);
    if (day)
      return `<c r="${at}" s="${day.hasTime ? TIME : DAY}"><v>${day.day}</v></c>`;
    if (!texts.has(value)) texts.set(value, texts.size);
    // What looks like a number and is not one: somebody who changes it wants to keep it so.
    const style = /^[-+]?[\d.,]+$/.test(value.trim()) ? TEXT : PLAIN;
    return `<c r="${at}" s="${style}" t="s"><v>${texts.get(value)}</v></c>`;
  };
  const lines = rows.map(
    (row, r) =>
      `<row r="${r + 1}">${row.map((value, c) => cell(value, r, c)).join("")}</row>`,
  );
  const columns = widths.map(
    (width, c) =>
      `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`,
  );
  const shared = [...texts.keys()].map(
    (text) => `<si><t xml:space="preserve">${escaped(text)}</t></si>`,
  );

  const parts = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    "_rels/.rels": relations([["officeDocument", "xl/workbook.xml"]]),
    "xl/workbook.xml": `${HEAD}<workbook ${NAMES} xmlns:r="${LINKS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": relations([
      ["worksheet", "worksheets/sheet1.xml"],
      ["styles", "styles.xml"],
      ["sharedStrings", "sharedStrings.xml"],
    ]),
    "xl/styles.xml": styles,
    "xl/worksheets/sheet1.xml": `${HEAD}<worksheet ${NAMES}>${columns.length ? `<cols>${columns.join("")}</cols>` : ""}<sheetData>${lines.join("")}</sheetData></worksheet>`,
    "xl/sharedStrings.xml": `${HEAD}<sst ${NAMES} uniqueCount="${shared.length}">${shared.join("")}</sst>`,
  };
  const packed = new Map();
  for (const [name, text] of Object.entries(parts))
    packed.set(name, await pack(new TextEncoder().encode(text)));
  return writeZip(packed);
}

/** Where a semicolon stands between the values, a comma stands before the decimals. With
    tabs either can be, and the numbers tell. */
export function hasCommas({ rows, separator }) {
  if (separator === ",") return false;
  const values = rows.flat();
  const count = (pattern) =>
    values.filter((v) => pattern.test(v.trim())).length;
  const commas = count(/^[-+]?(\d+|\d{1,3}(\.\d{3})+),\d+$/);
  const points = count(/^[-+]?(\d+|\d{1,3}(,\d{3})+)\.\d+$/);
  return commas > points || (commas === points && separator === ";");
}
