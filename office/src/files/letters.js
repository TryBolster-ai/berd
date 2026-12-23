import { signOf } from "./wingdings.js";
import { pack, unpack } from "./zip.js";

/* Letters that the converter reads wrongly or leaves out. Like the cells in cells.js,
   they are written in another way that means the same before the converter sees them. */

const WORDS =
  /^word\/(document\d*|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/i;
const SLIDES = /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/i;
const SYMBOL = /<w:sym\b([^>]*?)(?:\/>|>\s*<\/w:sym>)/g;
const CHUNK = 30_000;
/** Where the signs of fonts such as Wingdings are. */
const isSignOfFont = (code) => code >= 0xf000 && code <= 0xf0ff;
const isWingdings = (text) => /"Wingdings"/i.test(text);

/** A symbol such as a telephone or a ticked box can be written as a number. The converter
    drops the first part of that number, and another sign comes out. */
const inWords = (xml) =>
  xml.replace(SYMBOL, (symbol, about) => {
    const code = parseInt(/\bw:char="([0-9A-Fa-f]{4,5})"/.exec(about)?.[1], 16);
    const sign = isSignOfFont(code)
      ? isWingdings(about) && signOf(code)
      : code >= 0x20 && String.fromCodePoint(code);
    return sign ? `<w:t>&#x${sign.codePointAt(0).toString(16)};</w:t>` : symbol;
  });

/** PowerPoint makes an arrow of "-->" and a face of ":)": a letter by itself, with
    Wingdings as its font for signs. The words that follow often have that font too, and
    are still words. So only the letters that PowerPoint puts there by itself count. */
const ONE_LETTER =
  /(<a:sym typeface="Wingdings"(?:(?!<\/?a:r>).)*?<a:t>)([àßèçóJKL\uf000-\uf0ff])(?=<\/a:t>)/gs;
const inSlides = (xml) =>
  xml.replace(
    ONE_LETTER,
    (_, before, letter) => before + (signOf(letter.charCodeAt(0)) ?? letter),
  );

/** @param parts of a Word or PowerPoint file, see zip.js. Changed in place.
    @returns whether there was one */
export async function writeSymbolsOut(parts) {
  let isChanged = false;
  for (const [name, part] of parts) {
    const rewrite =
      (WORDS.test(name) && inWords) || (SLIDES.test(name) && inSlides);
    if (!rewrite) continue;
    const text = new TextDecoder().decode(await unpack(part));
    const changed = rewrite(text);
    if (changed === text) continue;
    parts.set(name, await pack(new TextEncoder().encode(changed)));
    isChanged = true;
  }
  return isChanged;
}

/** Word writes the numbers of many Chinese, Japanese and Korean letters in RTF as minus
    numbers, and the converter leaves those letters out. It also gets the bullets of a
    list wrong when they are written as numbers.
    @param bytes of an RTF file */
export function rewriteRtf(bytes) {
  // One byte is one letter in here, so nothing else can change.
  let text = "";
  for (let at = 0; at < bytes.length; at += CHUNK)
    text += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  const changed = text
    .replace(/\\u-(\d{1,5})/g, (_, n) => `\\u${65_536 - Number(n)}`)
    .replace(/(\\leveltext[^{}]*?)\\u(?:9679|9632|8226) ?\??/g, "$1\\u183 ?")
    .replace(/(\\leveltext[^{}]*?)\\u9675 ?\??/g, "$1o");
  return changed === text
    ? bytes
    : Uint8Array.from(changed, (c) => c.charCodeAt(0));
}
