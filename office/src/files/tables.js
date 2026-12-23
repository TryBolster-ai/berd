/* Text with commas in it, which spreadsheet programs write in different ways: with
   semicolons where a comma is part of a number, with tabs, and in the character set of an
   old computer. The converter has to be told, so this looks at the first lines. */

const LOOKED_AT = 20;
const COMMA = ",";

function decode(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel on Windows wrote this for a long time.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Outside of quotes, where it is part of a value. */
const count = (line, char) =>
  line.replace(/"[^"]*"/g, "").split(char).length - 1;

/** @returns the text in UTF-8 and what is between two values */
export function readTable(bytes, ext) {
  const text = decode(bytes);
  const lines = text.split(/\r?\n/, LOOKED_AT).filter(Boolean);
  const found = [COMMA, ";", "\t"]
    .map((char) => ({
      char,
      times: Math.min(...lines.map((line) => count(line, char))),
    }))
    .sort((a, b) => b.times - a.times)[0];
  const isClear = found.times > 0 && Number.isFinite(found.times);
  return {
    bytes: new TextEncoder().encode(text),
    delimiter: isClear ? found.char : ext === "tsv" ? "\t" : COMMA,
  };
}
