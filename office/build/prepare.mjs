import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fetchArchive } from "./archive.mjs";
import { isTaken } from "./contents.mjs";
import { createFolder } from "./folder.mjs";
import { checkFont, fontLicences, redirectFonts } from "./fonts.mjs";
import { isPatched, patched } from "./patches.mjs";
import { SOURCES } from "./sources.mjs";
import { openZip } from "./unzip.mjs";

/* The programs by others, ready to be handed out: without what HQ does not use, with our
   patches, and compressed. That takes minutes, so the result is kept until something in
   this folder changes. */

const FONTS = "fonts/fonts/";
const FONT_INDEX = "sdkjs/common/AllFonts.js";

/** @returns the folder they are in */
export async function prepare(cacheDir) {
  const target = path.join(cacheDir, `prepared-${recipe()}`);
  if (fs.existsSync(target)) return target;
  const editors = await fetchArchive(SOURCES.editors, cacheDir);
  const converter = await fetchArchive(SOURCES.converter, cacheDir);
  for (const old of fs.readdirSync(cacheDir))
    if (old.startsWith("prepared-") || old === "preparing")
      fs.rmSync(path.join(cacheDir, old), { recursive: true });

  console.log("Preparing the editors. This takes a few minutes.");
  const unfinished = path.join(cacheDir, "preparing");
  const folder = createFolder(unfinished);
  await addEditors(folder, editors);
  await addConverter(folder, converter);
  await folder.compress();
  folder.keepList();
  fs.renameSync(unfinished, target);
  return target;
}

/** Changes with anything that decides how the result looks. */
function recipe() {
  const all = createHash("sha256");
  const here = import.meta.dirname;
  for (const name of fs.readdirSync(here).sort())
    all.update(name).update(fs.readFileSync(path.join(here, name)));
  return all.digest("hex").slice(0, 12);
}

async function addEditors(folder, archive) {
  const zip = await openZip(archive);
  const entries = new Map(zip.entries.map((e) => [e.name, e]));
  const fonts = [];
  for (const entry of zip.entries) {
    const { name } = entry;
    if (name.endsWith(".br") || !isTaken(name)) continue;
    const original = await zip.read(entry);
    const data = changed(name, original);
    if (!data) continue;
    if (name.startsWith(FONTS)) fonts.push(path.posix.basename(name));
    const packed = data === original && entries.get(`${name}.br`);
    folder.put(`editors/${name}`, data, packed && (await zip.read(packed)));
  }
  await zip.close();
  if (fonts.length === 0) throw new Error("The archive has no fonts");
  // The editors ask for a list of more themes. There are none.
  folder.put("editors/themes.json", Buffer.from('{"themes":[]}'));
  folder.put("editors/fonts/LICENCES.txt", Buffer.from(fontLicences(fonts)));
}

/** A file as HQ hands it out, or null when it stays behind. */
function changed(name, data) {
  if (name === FONT_INDEX) return Buffer.from(redirectFonts(data.toString()));
  if (name.startsWith(FONTS))
    return checkFont(path.posix.basename(name), data) ? data : null;
  return isPatched(name) ? Buffer.from(patched(name, data.toString())) : data;
}

async function addConverter(folder, archive) {
  const zip = await openZip(archive);
  const read = (name) => {
    const entry = zip.entries.find((e) => path.posix.basename(e.name) === name);
    if (!entry) throw new Error(`The converter's archive has no ${name}`);
    return zip.read(entry);
  };
  for (const name of ["x2t.js", "x2t.wasm"])
    folder.put(`converter/${name}`, await read(name), await read(`${name}.br`));
  await zip.close();
}
