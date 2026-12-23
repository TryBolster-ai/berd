import { OfficeError } from "../conversation.js";
import { convert } from "../converter/convert.js";
import { formatOf, isLocked, needsPassword, NEW_FORMAT } from "./formats.js";
import { mendAxes } from "./axes.js";
import { rewriteCells } from "./cells.js";
import { noPicture } from "./drawing.js";
import { rewriteRtf, writeSymbolsOut } from "./letters.js";
import { hideLinked } from "./linked.js";
import { lossesIn } from "./losses.js";
import { takeOutMacros } from "./macros.js";
import { hideMetafiles, labelOf } from "./standIns.js";
import { hasCommas, sheetFile } from "./sheetFile.js";
import { readTable } from "./tables.js";
import { isWhole } from "./whole.js";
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
/** What the saved file will not have any more. Everyone who opens the file from here on
    hears of it, and only the first one has the file itself. */
const LOSSES = "losses.json";
/** How the editor's own form starts, for each kind. */
const STARTS = { document: "DOCY", sheet: "XLSY", slides: "PPTY" };

const DAMAGED = "This file could not be read. It may be damaged.";
const NOT_WHOLE =
  "Part of this file is missing or damaged. Look for another copy, or for an earlier version in its history.";

/** What the converter must not see, or would read wrongly.
    @returns {bytes, hidden}: the pictures that it got something else for, see
    `editable` */
async function prepared(kind, bytes) {
  const parts = readZip(bytes);
  if (!(await isWhole(parts))) throw new OfficeError("damaged", NOT_WHOLE);
  const hidden = await hideLinked(parts);
  const changes = [
    hidden.size > 0,
    await takeOutMacros(parts),
    kind === "sheet" && (await rewriteCells(parts)),
    kind === "sheet" && (await mendAxes(parts)),
    kind !== "sheet" && (await writeSymbolsOut(parts)),
  ];
  return { bytes: changes.some(Boolean) ? writeZip(parts) : bytes, hidden };
}

/** Like `convert`, for a file that may have a password. Old files say so only when the
    converter reads them. */
const convertLocked = (job) =>
  convert(job).catch((err) => {
    throw err.message === "password"
      ? needsPassword(Boolean(job.password))
      : err;
  });

/** Takes off the password. What comes out is the file as it was before it got one, down
    to the last byte of each part. */
async function unlocked({ kind, bytes, password }) {
  if (!isLocked(bytes)) return bytes;
  const ext = NEW_FORMAT[kind];
  return (await convertLocked({ bytes, from: ext, to: ext, password })).bytes;
}

/** @returns the file in the form it is saved in */
async function modern(given) {
  const { kind, ext, password } = given;
  const bytes = await unlocked(given);
  const from = formatOf(kind, ext, bytes);
  const to = NEW_FORMAT[kind];
  if (from === to) return bytes;
  if (from === "csv" || from === "tsv") {
    const table = readTable(bytes, ext);
    return sheetFile(table.rows, hasCommas(table));
  }
  const file = from === "rtf" ? rewriteRtf(bytes) : bytes;
  return (await convertLocked({ bytes: file, from, to, password })).bytes;
}

/** The editor's own form. A grey box is in the place of each picture in `hidden`. When
    the converter cannot redraw one of the old kinds of drawings, those get one too, and
    the file still opens. They are all there again in the saved file.
    @returns {{bytes, pictures: {name, bytes, original?}[]}} */
async function editable(kind, { bytes, hidden }) {
  const from = NEW_FORMAT[kind];
  const toBin = async (file, originals) => {
    const made = await convert({ from, to: "bin", bytes: file });
    const box = originals.size > 0 ? await noPicture(HIDDEN) : null;
    return {
      bytes: made.bytes,
      pictures: made.media.map(([name, picture]) => {
        const original = originals.get(labelOf(picture));
        return { name, bytes: original ? box : picture, original };
      }),
    };
  };
  try {
    return await toBin(bytes, hidden);
  } catch (err) {
    // Not because of a drawing. Everybody would get the file without them.
    if (err instanceof OfficeError) throw err;
    const parts = readZip(bytes);
    const drawings = await hideMetafiles(parts);
    if (drawings.size === 0) throw err;
    console.warn("[office] opened without its metafiles", err);
    return toBin(writeZip(parts), new Map([...hidden, ...drawings]));
  }
}

/** Throws with a sentence for the person when the file cannot be opened. */
export async function makeBase(file) {
  let made;
  let losses;
  try {
    const whole = await modern(file);
    made = await editable(file.kind, await prepared(file.kind, whole));
    losses = await lossesIn(file.kind, readZip(whole));
  } catch (err) {
    if (err instanceof OfficeError) throw err;
    console.error("[office]", err);
    throw new OfficeError("damaged", DAMAGED);
  }
  const start = new TextDecoder().decode(made.bytes.subarray(0, 4));
  if (start !== STARTS[file.kind]) throw new OfficeError("damaged", DAMAGED);
  const parts = new Map([[TEXT, await pack(made.bytes)]]);
  if (losses.length > 0)
    parts.set(
      LOSSES,
      await pack(new TextEncoder().encode(JSON.stringify(losses))),
    );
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

/** @returns {{text: Uint8Array, pictures: {name, bytes, original?}[], losses: string[]}} */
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
  const losses = parts.has(LOSSES)
    ? JSON.parse(new TextDecoder().decode(await unpack(parts.get(LOSSES))))
    : [];
  return { text: await unpack(parts.get(TEXT)), pictures, losses };
}
