import { pack, unpack } from "./zip.js";

/* Takes programs out of an office file before it is opened. Nobody who opens a file here
   is asked whether to run one, because none is ever run.

   The editors have a switch against macros, but it does not cover everything: functions
   that someone wrote for a spreadsheet ran all the same when it was opened. So the parts
   that can hold a program never reach them. What is saved afterwards has no macros. */

const PROGRAM = /(jsaProject|vbaProject|vbaData)[^/]*$/i;
/** The lists in a file that say which parts it has. */
const LISTS = /(\.rels|\[Content_Types\]\.xml)$/;
const MENTION =
  /<(Relationship|Override)\b[^>]*(jsaProject|vbaProject|vbaData)[^>]*\/>/gi;

/** @param parts of the file, see zip.js. Changed in place.
    @returns whether there was anything to take out */
export async function takeOutMacros(parts) {
  const programs = [...parts.keys()].filter((name) => PROGRAM.test(name));
  if (programs.length === 0) return false;
  for (const name of programs) parts.delete(name);
  for (const [name, part] of parts) {
    if (!LISTS.test(name)) continue;
    const text = new TextDecoder().decode(await unpack(part));
    const changed = text.replace(MENTION, "");
    if (changed !== text)
      parts.set(name, await pack(new TextEncoder().encode(changed)));
  }
  return true;
}
