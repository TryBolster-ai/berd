import { OfficeError } from "../conversation.js";
import { unpack } from "./zip.js";

/* Whether a file still has its end. The converter makes the best of a file that was cut
   off: it opens the half that is there and says nothing. Somebody would then edit that
   half, and it would be saved over the file. So such a file is not opened at all. */

/** The parts that hold what somebody wrote. */
const WRITTEN = {
  document: /^word\/document\d*\.xml$/i,
  sheet: /^xl\/(workbook\d*|sharedStrings|worksheets\/[^/]+)\.xml$/i,
  slides: /^ppt\/(presentation\d*|slides\/[^/]+)\.xml$/i,
};
const ENDS = 4_000;
const FIRST_TAG = /<([A-Za-z_][\w:.-]*)[^>]*?(\/?)>/;

function hasEnd(bytes) {
  const text = new TextDecoder();
  const start = FIRST_TAG.exec(text.decode(bytes.subarray(0, ENDS)));
  // Not written in the usual character set, or with a very long first line.
  if (!start) return true;
  const [, name, isAll] = start;
  return (
    isAll === "/" ||
    text.decode(bytes.subarray(-ENDS)).trimEnd().endsWith(`</${name}>`)
  );
}

/** @param parts of the file, see zip.js */
export async function mustBeWhole(kind, parts) {
  for (const [name, part] of parts)
    if (WRITTEN[kind].test(name) && !hasEnd(await unpack(part)))
      throw new OfficeError(
        "damaged",
        "Part of this file is missing. Look for another copy, or for an earlier version in its history.",
      );
}
