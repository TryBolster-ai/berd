export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

export const centre = (box: Box): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

export const holds = (box: Box, { x, y }: Point) =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/** Which ninth of a box a point is in, in words: "top left", "right", "middle". */
export function whereIn(box: Box, { x, y }: Point): string {
  const third = (part: number, names: [string, string, string]) =>
    names[Math.min(2, Math.max(0, Math.floor(part * 3)))];
  const words = [
    third((y - box.y) / box.height, ["top", "", "bottom"]),
    third((x - box.x) / box.width, ["left", "", "right"]),
  ].filter(Boolean);
  return words.join(" ") || "middle";
}

/** How far apart two boxes are, corner to corner. 0 when they touch or overlap. */
export const gap = (a: Box, b: Box) =>
  Math.hypot(
    Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width),
    Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height),
  );

export const around = (points: Point[]): Box => {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

/** The smallest box that holds all of these. */
export const union = (boxes: Box[]): Box =>
  around(
    boxes.flatMap((b) => [b, { x: b.x + b.width, y: b.y + b.height }] as const),
  );
