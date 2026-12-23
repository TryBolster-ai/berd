import { pack, unpack } from "./zip.js";

/* Two sorts of pictures bring the converter down.

   SVG drawings, when a file is written: it wants to make a PNG of each for old programs,
   and fails. PowerPoint and Word put one in for every icon.

   WMF and EMF, when a file is opened: the converter redraws them, and with some files it
   fails at that. Old documents are full of them.

   So it gets a tiny picture instead that says which one it stands for. The real one takes
   its place again in what the converter made, see putBack.js. */

const METAFILE = /(^|\/)media\/[^/]+\.(wmf|emf|wmz|emz)$/i;
const DRAWING = /\.svg$/i;

/** One point that cannot be seen. */
export const POINT = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

/** What comes after the end of a PNG means nothing to anybody else. */
export const standIn = (label) =>
  Uint8Array.from([...POINT, ...new TextEncoder().encode(label)]);

/** @returns what it stands for, or null for any other picture */
export const labelOf = (bytes) =>
  bytes.length > POINT.length && POINT.every((b, i) => bytes[i] === b)
    ? new TextDecoder().decode(bytes.subarray(POINT.length))
    : null;

/** For a file that is about to be opened.
    @param parts of the file, see zip.js. Changed in place.
    @returns the real pictures by their label. None when there were no metafiles. */
export async function hideMetafiles(parts) {
  const hidden = new Map();
  for (const [name, part] of parts) {
    const ext = METAFILE.exec(name)?.[2].toLowerCase();
    if (!ext) continue;
    hidden.set(name, { ext, bytes: await unpack(part) });
    parts.set(name, await pack(standIn(name), { store: true }));
  }
  return hidden;
}

/** For a file that is about to be written.
    @param pictures {name, bytes, original?}, see pictures.js
    @returns [name, bytes] for the converter */
export const withStandIns = (pictures) =>
  pictures.map(({ name, bytes, original }) => [
    name,
    original || DRAWING.test(name) ? standIn(name) : bytes,
  ]);
