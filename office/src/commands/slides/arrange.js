import { boxOf } from "./look.js";

/* Lines things up, as the buttons in the editor do for what is selected. One thing lines
   up with the slide, several with each other. */

export function lineUp(things, to) {
  const show = Api.GetPresentation();
  const boxes = things.map((thing) => ({ thing, ...boxOf(thing) }));
  const around =
    things.length === 1
      ? { x: 0, y: 0, width: show.GetWidth(), height: show.GetHeight() }
      : outlineOf(boxes);
  const WAYS = {
    left: () => ({ x: around.x }),
    center: (b) => ({ x: around.x + (around.width - b.width) / 2 }),
    right: (b) => ({ x: around.x + around.width - b.width }),
    top: () => ({ y: around.y }),
    middle: (b) => ({ y: around.y + (around.height - b.height) / 2 }),
    bottom: (b) => ({ y: around.y + around.height - b.height }),
  };
  if (to === "across") return spread(boxes, "x", "width", around);
  if (to === "down") return spread(boxes, "y", "height", around);
  const way = WAYS[to];
  if (!way)
    throw new Error(
      `Things line up ${Object.keys(WAYS).join(", ")}, across or down, and not "${to}"`,
    );
  for (const box of boxes) move(box, way(box));
}

export function outlineOf(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

/** The same gap between all of them. */
export function spread(boxes, start, size, around) {
  const sorted = [...boxes].sort((a, b) => a[start] - b[start]);
  const used = sorted.reduce((sum, box) => sum + box[size], 0);
  const gap = (around[size] - used) / Math.max(1, sorted.length - 1);
  let at = around[start];
  for (const box of sorted) {
    move(box, { [start]: at });
    at += box[size] + gap;
  }
}

export function move({ thing, x, y }, to) {
  thing.SetPosition(Math.round(to.x ?? x), Math.round(to.y ?? y));
}
