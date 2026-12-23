import { convert } from "../converter/convert.js";
import { checkWritten, NEW_FORMAT } from "./formats.js";
import { mendLevels } from "./levels.js";
import { mendNames } from "./names.js";
import { putBack } from "./putBack.js";
import { withStandIns } from "./standIns.js";
import { isWhole } from "./whole.js";
import { unpack, writeZip } from "./zip.js";

/* From the open editor back to a file. */

/** @param laidOut {pages, fonts}, see editor/pages.js
    @returns the file as a PDF */
export async function writePdf({ text, pictures, laidOut }) {
  const { bytes } = await convert({
    from: "bin",
    to: "pdf",
    bytes: text,
    media: withStandIns(pictures.all()),
    ...laidOut,
  });
  if (!startsAsPdf(bytes)) throw new Error("The PDF came out empty");
  return bytes;
}
const startsAsPdf = (bytes) =>
  new TextDecoder("latin1").decode(bytes.subarray(0, 5)) === "%PDF-";

const PICTURE = /Target="[^"]*media\/([^"/]+)"/g;

/** Every part of a file lists what it shows. A picture that is listed and not there is a
    hole in the file, and Word then says that it is damaged. */
async function missingPictures(parts) {
  const missing = new Set();
  const there = new Set([...parts.keys()].map((name) => name.split("/").pop()));
  for (const [name, part] of parts) {
    if (!name.endsWith(".rels")) continue;
    const text = new TextDecoder().decode(await unpack(part));
    for (const [, picture] of text.matchAll(PICTURE))
      if (!there.has(picture)) missing.add(picture);
  }
  return [...missing];
}

/**
 * @param text what the editor has, in its own form
 * @returns a whole file. Throws rather than give one that lacks something.
 */
export async function writeFile({ kind, text, pictures }) {
  const to = NEW_FORMAT[kind];
  const attempt = async () => {
    const all = pictures.all();
    const media = withStandIns(all);
    const { bytes } = await convert({ from: "bin", to, bytes: text, media });
    const parts = checkWritten(to, bytes);
    await putBack(parts, all);
    if (kind === "sheet") await mendNames(parts);
    if (kind === "document") await mendLevels(parts);
    // It could not be opened again.
    if (!(await isWhole(parts))) throw new Error("The file came out damaged");
    return { parts, missing: await missingPictures(parts) };
  };
  const first = await attempt();
  if (first.missing.length === 0) return writeZip(first.parts);
  await pictures.have(first.missing);
  const { parts, missing } = await attempt();
  if (missing.length) throw new Error(`The file has no ${missing.join(", ")}`);
  return writeZip(parts);
}
