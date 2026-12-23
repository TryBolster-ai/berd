import { asPng } from "./drawing.js";
import { LINKED } from "./linked.js";
import { labelOf, POINT } from "./standIns.js";
import { pack, unpack } from "./zip.js";

/* Puts the real pictures into a file that the converter wrote with stand-ins, see
   standIns.js. A drawing is in the file twice: as it is, and as a PNG for programs that
   cannot show it. Which of the two a stand-in is for depends on who links to it. */

const PICTURE = /(^|\/)media\/[^/]+$/;
const LINK = /<Relationship\b[^>]*>/g;
/** Links to the drawing itself. All others are for the PNG. */
const DRAWING =
  /<a:ext\b[^>]*>\s*<asvg:svgBlip\b[^>]*\br:embed="([^"]+)"[^>]*?(?:\/>|>\s*<\/asvg:svgBlip>)\s*<\/a:ext>/g;
const EMBEDDED = /\br:embed="([^"]+)"/g;
const TYPES = "[Content_Types].xml";
const TYPE_OF = {
  png: "image/png",
  svg: "image/svg+xml",
  wmf: "image/x-wmf",
  emf: "image/x-emf",
  wmz: "image/x-wmz",
  emz: "image/x-emz",
};

const nameOf = (path) => path.split("/").pop();
const extOf = (path) => path.split(".").pop().toLowerCase();
const textOf = async (part) => new TextDecoder().decode(await unpack(part));
const packText = (text) => pack(new TextEncoder().encode(text));

/** @param parts of the file, see zip.js. Changed in place.
    @param pictures the ones that the converter got stand-ins for, and any others */
export async function putBack(parts, pictures) {
  const places = await findPlaces(parts, pictures);
  if (places.size === 0) return;
  const wanted = await linkToReal(parts, places);
  for (const { path } of places.values()) parts.delete(path);
  for (const [path, picture] of wanted)
    parts.set(path, await realPart(picture, extOf(path)));
  await sayTypes(parts, new Set([...wanted.keys()].map(extOf)));
}

/** Where the stand-ins are, by the name of the picture in the file. */
async function findPlaces(parts, pictures) {
  const known = new Map(pictures.map((picture) => [picture.name, picture]));
  const longest = POINT.length + 200;
  const places = new Map();
  for (const [path, part] of parts) {
    if (!PICTURE.test(path) || part.size > longest) continue;
    const picture = known.get(labelOf(await unpack(part)));
    if (picture) places.set(nameOf(path), { path, picture });
  }
  return places;
}

/** Changes every link to a stand-in into one to the real picture.
    @returns the pictures that the file needs, by where they go */
async function linkToReal(parts, places) {
  const wanted = new Map();
  for (const [name, part] of [...parts]) {
    if (!name.endsWith(".rels")) continue;
    const links = await textOf(part);
    if (!links.includes("media/")) continue;
    const owner = name.replace("_rels/", "").replace(/\.rels$/, "");
    const text = await textOf(parts.get(owner));
    const drawings = new Set([...text.matchAll(DRAWING)].map(([, id]) => id));
    /** Links to the drawing the editor showed for a picture that is no drawing. */
    const needless = new Set();
    /** Links out of the file, which are written in another way. */
    const outside = new Set();
    const changed = links.replace(LINK, (link) => {
      const [, file] = /\bTarget="[^"]*media\/([^"/]+)"/.exec(link) ?? [];
      const place = places.get(file);
      if (!place) return link;
      const [, id] = /\bId="([^"]+)"/.exec(link);
      if (place.picture.original && drawings.has(id)) {
        needless.add(id);
        return "";
      }
      if (place.picture.original?.ext === LINKED) {
        outside.add(id);
        const target = new TextDecoder().decode(place.picture.original.bytes);
        return link
          .replace(/\bTarget="[^"]*"/, () => `Target="${target}"`)
          .replace(/\s*\/?>$/, ' TargetMode="External"/>');
      }
      const real = realName(file, place.picture, drawings.has(id));
      wanted.set(place.path.replace(file, real), place.picture);
      return link.replace(file, real);
    });
    if (changed !== links) parts.set(name, await packText(changed));
    if (needless.size + outside.size)
      parts.set(
        owner,
        await packText(
          text
            .replace(DRAWING, (all, id) => (needless.has(id) ? "" : all))
            .replace(EMBEDDED, (all, id) =>
              outside.has(id) ? `r:link="${id}"` : all,
            ),
        ),
      );
  }
  return wanted;
}

function realName(file, { original }, isDrawing) {
  const stem = file.replace(/\.\w+$/, "");
  if (original) return `${stem}.${original.ext}`;
  return isDrawing ? `${stem}.svg` : `${stem}-drawing.png`;
}

async function realPart({ bytes, original }, ext) {
  if (original) return pack(original.bytes);
  if (ext === "svg") return pack(bytes);
  const drawing = new Blob([bytes], { type: TYPE_OF.svg });
  // One that no browser can draw is still in the file as it was.
  const png = await asPng(drawing).catch(() => POINT);
  return pack(png, { store: true });
}

async function sayTypes(parts, endings) {
  const text = await textOf(parts.get(TYPES));
  const lines = [...endings]
    .filter((ext) => !new RegExp(`Extension="${ext}"`, "i").test(text))
    .map(
      (ext) => `<Default Extension="${ext}" ContentType="${TYPE_OF[ext]}"/>`,
    );
  if (lines.length)
    parts.set(
      TYPES,
      await packText(text.replace(/<Types\b[^>]*>/, (t) => t + lines.join(""))),
    );
}
