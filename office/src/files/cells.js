import { openSharedText } from "./sharedText.js";
import { pack, unpack } from "./zip.js";

/* The converter reads three kinds of cells wrongly. Nobody would notice, and the wrong
   values would be saved over the right ones. So they are written in another way that
   means the same before the converter sees the file.

   Words that are in the cell itself. Excel keeps them in one list for the whole file, but
   many programs that export a spreadsheet do not, and neither does the converter when it
   reads a CSV file. Every such cell got the words of the one before.

   Errors such as #N/A. Every error in the file became the first one. A formula is worked
   out again when the file opens. An error without a formula becomes a formula that gives
   this error.

   Dates written as text, which only a few programs do. Only the year was left. */

const SHEET = /^xl\/worksheets\/[^/]+\.xml$/i;
const WRONG = /\bt=(["'])(inlineStr|e|d)\1/;
/** A cell with everything in it. Some programs put a prefix before every name. */
const CELL = /<((?:[\w.-]+:)?)c\b([^>]*[^>/])>([\s\S]*?)<\/\1c>/g;
const WORDS = /<((?:[\w.-]+:)?)is\s*(?:\/>|>([\s\S]*?)<\/\1is>)/;
const VALUE = /<((?:[\w.-]+:)?)v\b[^>]*>([\s\S]*?)<\/\1v>/;
const FORMULA = /<(?:[\w.-]+:)?f\b/;
/** The cells of such a formula belong together, and none can get one of its own. */
const LARGE_FORMULA = /\bt=(["'])(array|dataTable)\1/;

const DAY_MS = 86_400_000;
/** Day 0, as spreadsheets count. */
const START = Date.UTC(1899, 11, 30);

function wordsIn(inside, shared) {
  const [all = "", prefix, words = ""] = WORDS.exec(inside) ?? [];
  const plain = prefix
    ? words.replaceAll(`</${prefix}`, "</").replaceAll(`<${prefix}`, "<")
    : words;
  return {
    type: ' t="s"',
    inside: inside.replace(all, ""),
    value: shared.placeOf(plain),
  };
}

function errorIn(inside, prefix, isLarge) {
  if (FORMULA.test(inside))
    return { type: "", inside: inside.replace(VALUE, "") };
  const [all, , error] = VALUE.exec(inside) ?? [];
  if (!all || isLarge) return null;
  const formula = `<${prefix}f>${error}</${prefix}f>`;
  return { type: "", inside: inside.replace(all, formula) };
}

function dateIn(inside) {
  const [all, , text = ""] = VALUE.exec(inside) ?? [];
  // Without a time zone it is meant as it is.
  const at = Date.parse(
    /T.*(Z|[+-]\d\d:\d\d)$/.test(text)
      ? text
      : `${text}${text.includes("T") ? "" : "T00:00"}Z`,
  );
  if (Number.isNaN(at)) return null;
  return {
    type: "",
    inside: inside.replace(all, ""),
    value: (at - START) / DAY_MS,
  };
}

function rewrite(text, shared) {
  const isLarge = LARGE_FORMULA.test(text);
  return text.replace(CELL, (cell, prefix, about, inside) => {
    const kind = WRONG.exec(about)?.[2];
    if (!kind) return cell;
    const better =
      kind === "inlineStr"
        ? wordsIn(inside, shared)
        : kind === "e"
          ? errorIn(inside, prefix, isLarge)
          : dateIn(inside);
    if (!better) return cell;
    const value =
      better.value === undefined
        ? ""
        : `<${prefix}v>${better.value}</${prefix}v>`;
    const kept = about.replace(/\s*\bt=(["'])\w+\1/, better.type);
    return `<${prefix}c${kept}>${better.inside}${value}</${prefix}c>`;
  });
}

/** @param parts of the file, see zip.js. Changed in place.
    @returns whether anything had to be written in another way */
export async function rewriteCells(parts) {
  const read = async (name) =>
    new TextDecoder().decode(await unpack(parts.get(name)));
  const write = async (name, text) =>
    void parts.set(name, await pack(new TextEncoder().encode(text)));
  let shared = null;
  for (const name of [...parts.keys()].filter((n) => SHEET.test(n))) {
    const text = await read(name);
    if (!WRONG.test(text)) continue;
    shared ??= await openSharedText({ parts, read, write });
    await write(name, rewrite(text, shared));
  }
  await shared?.save();
  return Boolean(shared);
}
