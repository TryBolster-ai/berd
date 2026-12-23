/* The size of a preview: sharp in a tile on a screen with two dots in every place, and
   still about 20 KB. */

export const WIDTH = 440;
export const HEIGHT = 293;
/** What sticks out over the frame is kept, for places with another shape than a tile.
    Not all of it: a chat of a hundred screens would be a line two dots wide. */
const WIDEST = 660;
const TALLEST = 616;

export interface Size {
  width: number;
  height: number;
}

/** How large something is drawn to fill the frame, and how much of that is kept.
    @param enlarge for what is drawn by its lines, and is sharp at any size */
export function fill({ width, height }: Size, { enlarge = false } = {}) {
  const most = enlarge ? Number.POSITIVE_INFINITY : 1;
  const scale = Math.min(most, Math.max(WIDTH / width, HEIGHT / height));
  return {
    scale,
    width: Math.max(1, Math.min(WIDEST, Math.round(width * scale))),
    height: Math.max(1, Math.min(TALLEST, Math.round(height * scale))),
  };
}

export function canvasOf({ width, height }: Size) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("This browser cannot draw");
  pen.imageSmoothingQuality = "high";
  return { canvas, pen };
}

/** A picture that fills the frame, with its middle in the middle. A tall one starts at
    its top, where a screenshot of a page has its name. */
export function filled(source: CanvasImageSource, size: Size) {
  const { scale, ...kept } = fill(size);
  const { canvas, pen } = canvasOf(kept);
  const width = size.width * scale;
  pen.drawImage(
    source,
    (kept.width - width) / 2,
    0,
    width,
    size.height * scale,
  );
  return canvas;
}

/** How light what is on a canvas is, from 0 to 1, and how much of it is empty. */
export function lightOf(canvas: HTMLCanvasElement) {
  // Few dots say it as well as many.
  const { pen } = canvasOf({ width: 32, height: 32 });
  pen.drawImage(canvas, 0, 0, 32, 32);
  const { data } = pen.getImageData(0, 0, 32, 32);
  let seen = 0;
  let light = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    seen += alpha;
    light +=
      alpha *
      ((0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255);
  }
  return { light: seen ? light / seen : 0, empty: 1 - seen / (32 * 32) };
}
