import { pack, unpack } from "./zip.js";

/* Charts in spreadsheets that a program made. A widely used one, openpyxl, writes that
   both axes of a chart stand on the left. Excel goes by what kind of axis each is, but the
   editor believes the file: it drew the axes over each other and no bars. So the axis
   along the bottom is put there before the file is opened. */

const CHART = /^xl\/charts\/chart[^/]*\.xml$/i;
const AXIS = /<((?:\w+:)?)(catAx|dateAx|valAx|serAx)>[\s\S]*?<\/\1\2>/g;
const PLACE = /(<(?:\w+:)?axPos val=")([lrtb])(")/;
const LYING_BARS = /<(?:\w+:)?barDir val="bar"/;
const isUpright = (place) => place === "l" || place === "r";

const idIn = (axis, tag) =>
  new RegExp(`<(?:\\w+:)?${tag} val="([^"]+)"`).exec(axis)?.[1];

/** @returns the text of a chart, where two axes that cross do not have the same direction */
export function rightAxes(text) {
  const axes = [...text.matchAll(AXIS)].map(([all, , kind]) => ({
    all,
    kind,
    id: idIn(all, "axId"),
    crosses: idIn(all, "crossAx"),
    place: PLACE.exec(all)?.[2],
  }));
  let right = text;
  const seen = new Set();
  for (const axis of axes) {
    const other = axes.find(({ id }) => id === axis.crosses);
    if (!other?.place || !axis.place || seen.has(axis.id)) continue;
    seen.add(axis.id).add(other.id);
    if (isUpright(axis.place) !== isUpright(other.place)) continue;
    // Two of numbers are in a chart of points, which names the one along the bottom first.
    const [along, up] =
      axis.kind === "valAx" && other.kind !== "valAx"
        ? [other, axis]
        : [axis, other];
    const [bottom, left] = LYING_BARS.test(text) ? [up, along] : [along, up];
    for (const [{ all }, place] of [
      [bottom, "b"],
      [left, "l"],
    ])
      right = right.replace(all, () => all.replace(PLACE, `$1${place}$3`));
  }
  return right;
}

/** @param parts of the file, see zip.js. Changed in place.
    @returns whether there was anything to put right */
export async function mendAxes(parts) {
  let isChanged = false;
  for (const [name, part] of parts) {
    if (!CHART.test(name)) continue;
    const text = new TextDecoder().decode(await unpack(part));
    const right = rightAxes(text);
    if (right === text) continue;
    parts.set(name, await pack(new TextEncoder().encode(right)));
    isChanged = true;
  }
  return isChanged;
}
