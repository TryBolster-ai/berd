import { namesIn } from "./fontNames.mjs";

/* Which fonts HQ may hand out, and what is drawn instead of the others.

   The archive also holds Arial and Calibri, which belong to Monotype and Microsoft and
   may not be passed on. Both stay in the font menu and in files, and are drawn with
   Arimo and Carlito: these were made to be exactly as wide, so lines and pages end in
   the same places. */

const OFL = "SIL Open Font License 1.1";
const APACHE = "Apache License 2.0";

/** The licence of each font by the start of its file name, and what the file itself has
    to say for that to be true. A new font in the archive stops the build until someone
    has read its licence and added it here. */
const FONTS = [
  { file: /^(Arimo|Cousine|Tinos)-/, licence: OFL, says: /Open Font License/ },
  { file: /^Asana-Math/, licence: OFL, says: /OPEN FONT LICENSE/i },
  { file: /^Caladea-/, licence: APACHE, says: /Apache License/ },
  { file: /^Carlito-/, licence: OFL, says: /Open Font License/ },
  {
    file: /^DejaVu/,
    licence: "Bitstream Vera Fonts licence, changes in the public domain",
    says: /Permission is hereby granted, free of charge/,
  },
  { file: /^Droid/, licence: APACHE, says: /Apache License/ },
  { file: /^(Hind|IBMPlexMono)-/, licence: OFL, says: /Open Font License/ },
  { file: /^Noto/, licence: OFL, says: /Open Font License/ },
  { file: /^OpenKhmerSchool-/, licence: OFL, says: /OFL/ },
  {
    file: /^OpenSans-/,
    licence: APACHE,
    // The file only names its owner. Google published this version under Apache 2.0.
    says: /Google Corporation/,
  },
  { file: /^Roboto/, licence: APACHE, says: /Apache License/ },
  { file: /^SymbolNeu/, licence: APACHE, says: /Apache License/ },
  {
    // Later versions may not be used by companies for free. This one may.
    file: /^Symbola717/,
    licence: "Free for any use",
    says: /offered free for any use/,
  },
  {
    file: /^Ubuntu/,
    licence: "Ubuntu Font Licence 1.0",
    says: /Ubuntu Font Licence/,
  },
  {
    file: /^WenQuan/,
    licence: "GPL 2 with the font embedding exception",
    says: /GPL2 with font embedding exception/,
  },
  {
    file: /^komorebi-gothic/,
    licence: "Free to use, copy, change and sell",
    says: /Unlimited permission is granted/,
  },
  {
    // The bullets and arrows of LibreOffice, which it is published with.
    file: /^opens___/,
    licence: "Mozilla Public License 2.0 and LGPL 3",
    says: /Sun Microsystems/,
  },
];

const NOT_OURS =
  /^(arial|arialbd|arialbi|ariali|calibri|calibrib|calibrii|calibriz)\.ttf$/i;
/** The faces of both, as the engine counts them. */
const NOT_OURS_FACES = 8;
const DRAWN_WITH = { Arial: "Arimo", Calibri: "Carlito" };

/** Whether a font may be handed out. Throws for one nobody has looked at. */
export function checkFont(file, data) {
  if (NOT_OURS.test(file)) return false;
  const known = FONTS.find((f) => f.file.test(file));
  const { copyright = "", licence = "", licenceUrl = "" } = namesIn(data);
  if (!known?.says.test(`${copyright}\n${licence}\n${licenceUrl}`))
    throw new Error(
      `The licence of the font ${file} is not known. Read it and add it to office/build/fonts.mjs.`,
    );
  return true;
}

/** A page for the folder of fonts that says under which licence each one is. */
export const fontLicences = (files) =>
  files
    .filter((file) => !NOT_OURS.test(file))
    .sort()
    .map((file) => `${file}: ${FONTS.find((f) => f.file.test(file)).licence}`)
    .join("\n");

/**
 * Points the names Arial and Calibri at the fonts they are drawn with.
 *
 * The engine looks a face up by the name inside its file. So putting other files in
 * their place turns text into garbage: the names have to leave the table that faces are
 * picked from, and the list of names has to give the numbers of the other files.
 */
export function redirectFonts(index) {
  const must = (found, what) => {
    if (!found) throw new Error(`AllFonts.js is not as expected: ${what}`);
    return found;
  };
  must(
    index.includes('window["__all_fonts_js_version__"] = 2;'),
    "its version",
  );
  let changed = index;
  for (const [name, other] of Object.entries(DRAWN_WITH)) {
    const [, files] = must(
      new RegExp(`\\["${other}"(,[^\\]]*)\\]`).exec(index),
      other,
    );
    const [entry] = must(
      new RegExp(`\\["${name}",[^\\]]*\\]`).exec(index),
      name,
    );
    changed = changed.replace(entry, `["${name}"${files}]`);
  }
  const [table, before, packed] = must(
    /(window\["g_fonts_selection_bin"\] = ")([^"]+)"/.exec(changed),
    "the table of faces",
  );
  return changed.replace(table, () => `${before}${withoutFaces(packed)}"`);
}

/** The table is a count, then one record for each face: its length, and the name with
    the length of that before it. */
function withoutFaces(packed) {
  const table = Buffer.from(packed, "base64");
  const count = table.readInt32LE(0);
  const kept = [];
  let at = 4;
  for (let i = 0; i < count; i++) {
    const length = table.readInt32LE(at);
    const nameLength = table.readInt32LE(at + 4);
    const name = table.toString("utf8", at + 8, at + 8 + nameLength);
    if (!Object.hasOwn(DRAWN_WITH, name))
      kept.push(table.subarray(at, at + length));
    at += length;
  }
  if (at !== table.length || count - kept.length !== NOT_OURS_FACES)
    throw new Error("The table of faces in AllFonts.js is not as expected");
  const head = Buffer.alloc(4);
  head.writeInt32LE(kept.length);
  return Buffer.concat([head, ...kept]).toString("base64");
}
