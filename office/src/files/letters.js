import { pack, unpack } from "./zip.js";

/* Letters that the converter reads wrongly or leaves out. Like the cells in cells.js,
   they are written in another way that means the same before the converter sees them. */

const WRITTEN =
  /^word\/(document\d*|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/i;
const SYMBOL =
  /<w:sym\b[^>]*?\bw:char="([0-9A-Fa-f]{4,5})"[^>]*?(?:\/>|>\s*<\/w:sym>)/g;
const CHUNK = 30_000;
/** Where the signs of fonts such as Wingdings are. Those it reads well. */
const isSignOfFont = (code) => code >= 0xf000 && code <= 0xf0ff;

/** A symbol such as a telephone or a ticked box can be written as a number. The converter
    drops the first part of that number, and another sign comes out.
    @param parts of a Word file, see zip.js. Changed in place.
    @returns whether there was one */
export async function writeSymbolsOut(parts) {
  let isChanged = false;
  for (const [name, part] of parts) {
    if (!WRITTEN.test(name)) continue;
    const text = new TextDecoder().decode(await unpack(part));
    const changed = text.replace(SYMBOL, (symbol, hex) => {
      const code = parseInt(hex, 16);
      return isSignOfFont(code) || code < 0x20
        ? symbol
        : `<w:t>&#x${hex};</w:t>`;
    });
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
