import { isInOrder } from "./xml.js";
import { unpack } from "./zip.js";

/* Whether a file still is what its maker wrote. The converter makes the best of a damaged
   one: it opens what comes before the damage, or an empty page, and says nothing. Somebody
   would then edit that, and it would be saved over the file. So such a file is not opened
   at all, as in Word, Excel and PowerPoint. It can still be downloaded.

   What the converter writes is looked at in the same way, before it takes the place of the
   file that is there. */

/** What the editors read. What other programs put beside it does not matter to them. */
const READ =
  /^(\[Content_Types\]\.xml|_rels\/\.rels|(word|xl|ppt)\/.*\.(xml|rels))$/i;
/** Links to what a file cannot do without: its text, its sheets, its slides. A picture may
    be gone, many programs leave such links behind. */
const NEEDED = /\bType="[^"]*\/(worksheet|slide)"/;
/** Only the first links of a file lead to its text. The converter writes the same sort of
    link in other places, where it leads nowhere. */
const TEXT = /\bType="[^"]*\/officeDocument"/;
const LINK = /<Relationship\b[^>]*>/g;
const START = "_rels/.rels";

/** Not in the usual character set. Hardly any program writes one, and the converter knows
    it. */
const isOtherSet = (bytes) =>
  (bytes[0] === 0xff && bytes[1] === 0xfe) ||
  (bytes[0] === 0xfe && bytes[1] === 0xff);

/** The parts that a part of the file cannot do without, by name. */
function* neededBy(name, links) {
  // Links are given from where the part is that has them.
  const from = `file:///${name.replace("_rels/", "").replace(/\.rels$/, "")}`;
  for (const [link] of links.matchAll(LINK)) {
    if (!(name === START ? TEXT : NEEDED).test(link)) continue;
    if (/\bTargetMode="External"/i.test(link)) continue;
    const target = /\bTarget="([^"]*)"/.exec(link)?.[1] ?? "";
    yield decodeURIComponent(new URL(target, from).pathname).slice(1);
  }
}

/** @param parts of the file, see zip.js */
export async function isWhole(parts) {
  const names = new Set([...parts.keys()].map((name) => name.toLowerCase()));
  if (!names.has(START)) return false;
  for (const [name, part] of parts) {
    if (!READ.test(name)) continue;
    const bytes = await unpack(part);
    if (isOtherSet(bytes)) continue;
    const text = new TextDecoder().decode(bytes);
    if (!isInOrder(text)) return false;
    if (!name.endsWith(".rels")) continue;
    for (const needed of neededBy(name, text))
      if (!names.has(needed.toLowerCase())) return false;
  }
  return true;
}
