import { OfficeError } from "../conversation.js";
import { convert } from "../converter/convert.js";
import { formatOf, hasPassword, NEW_FORMAT } from "./formats.js";
import { rewriteCells } from "./cells.js";
import { noPicture } from "./drawing.js";
import { rewriteRtf, writeSymbolsOut } from "./letters.js";
import { takeOutMacros } from "./macros.js";
import { hideMetafiles, labelOf } from "./standIns.js";
import { readTable } from "./tables.js";
import { mustBeWhole } from "./whole.js";
import { pack, readZip, unpack, writeZip } from "./zip.js";

/* From a file to what an editor starts from: the text in the editor's own form, and the
   pictures. Together they are the "base", packed as a zip. Two computers can come to a
   slightly different one, and changes only fit the one they were made on. So the first
   one is kept by HQ and everyone else gets that. */

const TEXT = "Editor.bin";
const MEDIA = "media/";
/** Drawn in the place of a picture that the editor cannot show. */
const HIDDEN = [
  "This picture cannot be shown here.",
  "It stays in the file as it is.",
];
/** Pictures that the editor cannot show, by the name of the one it shows instead. */
const ORIGINALS = "originals/";
/** How the editor's own form starts, for each kind. */
const STARTS = { document: "DOCY", sheet: "XLSY", slides: "PPTY" };

const DAMAGED = "This file could not be read. It may be damaged.";

/** What the converter must not see, or would read wrongly. */
async function prepared(kind, bytes) {
  const parts = readZip(bytes);
  await mustBeWhole(kind, parts);
  const changes = [
    await takeOutMacros(parts),
    kind === "sheet" && (await rewriteCells(parts)),
    kind !== "sheet" && (await writeSymbolsOut(parts)),
  ];
  return changes.some(Boolean) ? writeZip(parts) : bytes;
}

/** @returns the file in the form it is saved in */
async function modern({ kind, ext, bytes }) {
  const from = formatOf(kind, ext, bytes);
  const to = NEW_FORMAT[kind];
  if (from === to) return bytes;
  const job =
    from === "csv" || from === "tsv"
      ? { ...readTable(bytes, ext), from: "csv" }
      : { bytes: from === "rtf" ? rewriteRtf(bytes) : bytes, from };
  const { bytes: made } = await convert({ ...job, to }).catch((err) => {
    throw err.message === "password" ? hasPassword() : err;
  });
  return made;
}

/** The editor's own form. When the converter cannot redraw a picture in the file, the
    file still opens, with a grey box in the place of each picture of that sort. They are
    all there again in the saved file.
    @returns {{bytes, pictures: {name, bytes, original?}[]}} */
async function editable(kind, bytes) {
  const from = NEW_FORMAT[kind];
  const toBin = (file) => convert({ from, to: "bin", bytes: file });
  try {
    const made = await toBin(bytes);
    return {
      bytes: made.bytes,
      pictures: made.media.map(([name, picture]) => ({ name, bytes: picture })),
    };
  } catch (err) {
    const parts = readZip(bytes);
    const hidden = await hideMetafiles(parts);
    if (hidden.size === 0) throw err;
    console.warn("[office] opened without its metafiles", err);
    const made = await toBin(writeZip(parts));
    const box = await noPicture(HIDDEN);
    return {
      bytes: made.bytes,
      pictures: made.media.map(([name, picture]) => {
        const original = hidden.get(labelOf(picture));
        return { name, bytes: original ? box : picture, original };
      }),
    };
  }
}

/** Throws with a sentence for the person when the file cannot be opened. */
export async function makeBase(file) {
  let made;
  try {
    const bytes = await prepared(file.kind, await modern(file));
    made = await editable(file.kind, bytes);
  } catch (err) {
    if (err instanceof OfficeError) throw err;
    console.error("[office]", err);
    throw new OfficeError("damaged", DAMAGED);
  }
  const start = new TextDecoder().decode(made.bytes.subarray(0, 4));
  if (start !== STARTS[file.kind]) throw new OfficeError("damaged", DAMAGED);
  const parts = new Map([[TEXT, await pack(made.bytes)]]);
  for (const { name, bytes, original } of made.pictures) {
    parts.set(MEDIA + name, await pack(bytes, { store: true }));
    if (original)
      parts.set(
        `${ORIGINALS}${name}.${original.ext}`,
        await pack(original.bytes),
      );
  }
  return writeZip(parts);
}

/** What the file has in the place of the pictures that the editor shows. The converter
    makes a drawing of a metafile, with the same name but for the end. */
async function originalsIn(parts) {
  const originals = new Map();
  for (const [path, part] of parts) {
    const [, folder, name, ext] = /^(\w+\/)(.+)\.(\w+)$/.exec(path) ?? [];
    const original = async () => ({ ext, bytes: await unpack(part) });
    if (folder === ORIGINALS) originals.set(name, await original());
    if (folder === MEDIA && /^[we]m[fz]$/i.test(ext))
      originals.set(`${name}.svg`, await original());
  }
  return originals;
}

/** @returns {{text: Uint8Array, pictures: {name, bytes, original?}[]}} */
export async function openBase(base) {
  const parts = readZip(base);
  const originals = await originalsIn(parts);
  const pictures = [];
  for (const [path, part] of parts) {
    if (!path.startsWith(MEDIA)) continue;
    const name = path.slice(MEDIA.length);
    const original = originals.get(name);
    pictures.push({ name, bytes: await unpack(part), original });
  }
  return { text: await unpack(parts.get(TEXT)), pictures };
}
