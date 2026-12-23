import { unpack } from "./zip.js";

/* What a file has that the editors do not keep when they save it. A person hears of it
   before they change anything. Found by saving files with one of each thing in it and
   comparing the two. What only moves, such as pen strokes that become a picture of them,
   is not in here. */

const textOf = async (part) => new TextDecoder().decode(await unpack(part));

/** A part of the file, what to look for in it, and its name for people, as in "it loses
    its ...". The first list is for every kind of file. */
const NOT_KEPT_ANYWHERE = [
  // Taken out before the editor sees the file, see macros.js.
  [/(vbaProject|jsaProject)[^/]*$/i, /^/, "macros"],
];
const NOT_KEPT = {
  // The values of checkboxes in cells stay, as TRUE and FALSE.
  sheet: [
    [/^xl\/featurePropertyBag\//, /type="Checkbox"/, "checkboxes in cells"],
    [/^xl\/worksheets\/[^/]+\.xml$/, /<scenario\b/, "scenarios"],
    [/^xl\/workbook\.xml$/, /<customWorkbookView\b/, "custom views"],
    [/^xl\/model\//, /^/, "data model"],
  ],
  slides: [
    [/^ppt\/presentation\.xml$/, /<p14:section\b/, "sections"],
    [/^ppt\/presentation\.xml$/, /<p:embeddedFont\b/, "built-in fonts"],
    [/^ppt\/presentation\.xml$/, /<p:custShow\b/, "custom shows"],
  ],
};

/** @param parts of the file as it was before anything was taken out, see zip.js
    @returns the names of what will be missing, in the order of the lists here */
export async function lossesIn(kind, parts) {
  const lost = [];
  for (const [where, what, name] of [
    ...NOT_KEPT_ANYWHERE,
    ...(NOT_KEPT[kind] ?? []),
  ])
    for (const [path, part] of parts)
      if (where.test(path) && what.test(await textOf(part))) {
        lost.push(name);
        break;
      }
  if (kind === "slides" && (await hasLooseDiagram(parts)))
    lost.push("diagrams");
  return lost;
}

/** A SmartArt diagram is in the file twice: as a list of points, and as shapes that each
    name their point. The editor leaves out a shape without one. PowerPoint always writes
    both, but some other programs do not. */
async function hasLooseDiagram(parts) {
  const idsIn = async (where, tag) => {
    const ids = [];
    for (const [path, part] of parts)
      if (where.test(path))
        for (const [, id] of (await textOf(part)).matchAll(tag)) ids.push(id);
    return ids;
  };
  const shapes = await idsIn(
    /^ppt\/diagrams\/drawing[^/]*\.xml$/,
    /<dsp:sp\b[^>]*\bmodelId="([^"]+)"/g,
  );
  if (shapes.length === 0) return false;
  const points = new Set(
    await idsIn(
      /^ppt\/diagrams\/data[^/]*\.xml$/,
      /<dgm:pt\b[^>]*\bmodelId="([^"]+)"/g,
    ),
  );
  return shapes.some((id) => !points.has(id));
}
