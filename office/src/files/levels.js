import { pack, unpack } from "./zip.js";

/* The marks of lists in a document that is written.

   Word can write every level of a list in plain numbers, as in "1.1" below a chapter "I".
   The converter writes for each level whether that is so, also when it is not. LibreOffice
   only looks whether anything is said about it, and showed "1." where "a." should be. Left
   out means the same as "no", for Word too. */

const NUMBERS = "word/numbering.xml";
const NOT_PLAIN = /<w:isLgl w:val="(?:false|0|off)"\s*\/>/g;

export const rightLevels = (text) => text.replace(NOT_PLAIN, "");

/** @param parts of a .docx, changed in place */
export async function mendLevels(parts) {
  const part = parts.get(NUMBERS);
  if (!part) return;
  const text = new TextDecoder().decode(await unpack(part));
  parts.set(NUMBERS, await pack(new TextEncoder().encode(rightLevels(text))));
}
