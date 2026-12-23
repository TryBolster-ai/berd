import { pack, unpack } from "./zip.js";

/* Names for cells in a saved spreadsheet, such as "tax_rate". A few of them mean something
   to Excel, and the converter writes two of those wrongly.

   The rows that are printed on top of every page lost the start of their name, and Excel
   then took them for a name that somebody gave. The range of a filter was in the list
   twice, which is an error in the file. */

const BOOK = "xl/workbook.xml";
const NAME = /<definedName\b([^>]*)>[^<]*<\/definedName>/g;
const TITLES = 'name="Print_Titles"';

/** @returns the text of the main part of a spreadsheet, with these names put right */
export function rightNames(text) {
  const seen = new Set();
  return text.replace(NAME, (all, about) => {
    const sheet = /\blocalSheetId="(\d+)"/.exec(about)?.[1] ?? "";
    // Without a sheet it is a name that somebody gave.
    const right = sheet
      ? all.replace(TITLES, 'name="_xlnm.Print_Titles"')
      : all;
    const name = /\bname="([^"]*)"/.exec(right)?.[1].toLowerCase();
    const key = `${sheet} ${name}`;
    if (seen.has(key)) return "";
    seen.add(key);
    return right;
  });
}

/** @param parts of the file, see zip.js. Changed in place. */
export async function mendNames(parts) {
  const text = new TextDecoder().decode(await unpack(parts.get(BOOK)));
  const right = rightNames(text);
  if (right !== text)
    parts.set(BOOK, await pack(new TextEncoder().encode(right)));
}
