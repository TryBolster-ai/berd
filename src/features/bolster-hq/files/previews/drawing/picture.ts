import { addressFor } from "../../editors/media/address";
import { canvasOf, filled, HEIGHT, lightOf, type Size, WIDTH } from "./frame";
import type { Draw } from "./types";

/** Around something that does not fill the frame. */
const MARGIN = 32;
/** A small picture is not blown up further than this. */
const MOST_LARGER = 2;
/** Smaller than this it is an icon, and not a photo to fill a tile with. */
const SMALL = { width: WIDTH / 2, height: HEIGHT / 2 };
/** So much of a picture without anything in it is no accident at its edge. */
const CUT_OUT = 0.02;

const LIGHT = "#f5f4f2";
const DARK = "#2a2729";
/** Lighter than this, it would be lost on a light ground. */
const NEEDS_DARK = 0.8;

async function vector(data: Blob) {
  const { url, release } = await addressFor(data, "image/svg+xml");
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // It may not say how large it is.
    const size = {
      width: image.naturalWidth || WIDTH,
      height: image.naturalHeight || HEIGHT,
    };
    return { source: image, size, end: release };
  } catch (err) {
    release();
    throw err;
  }
}

async function dots(data: Blob) {
  const source = await createImageBitmap(data);
  const size = { width: source.width, height: source.height };
  return { source, size, end: () => source.close() };
}

/**
 * All of a logo or an icon, on a ground it stands out from. Both are often black or
 * white on nothing, and half of them could not be seen in a list that is dark or light.
 * The ground is part of the preview, so that it is right in both.
 */
function whole(source: CanvasImageSource, size: Size, mostLarger: number) {
  const scale = Math.min(
    mostLarger,
    (WIDTH - 2 * MARGIN) / size.width,
    (HEIGHT - 2 * MARGIN) / size.height,
  );
  const [width, height] = [size.width * scale, size.height * scale];
  const at = { x: (WIDTH - width) / 2, y: (HEIGHT - height) / 2 };
  const { canvas, pen } = canvasOf({ width: WIDTH, height: HEIGHT });
  pen.drawImage(source, at.x, at.y, width, height);
  const { light } = lightOf(canvas);
  // Behind what is there.
  pen.globalCompositeOperation = "destination-over";
  pen.fillStyle = light > NEEDS_DARK ? DARK : LIGHT;
  pen.fillRect(0, 0, WIDTH, HEIGHT);
  return canvas;
}

/** A photo fills the tile. What is small, cut out or a drawing shows as a whole. */
export const drawPicture: Draw = async ({ file, data }) => {
  if (!data) return null;
  const isVector = file.ext === "svg";
  const { source, size, end } = await (isVector ? vector : dots)(data);
  try {
    if (isVector) return whole(source, size, Number.POSITIVE_INFINITY);
    const isSmall = size.width < SMALL.width && size.height < SMALL.height;
    if (isSmall) return whole(source, size, MOST_LARGER);
    const canvas = filled(source, size);
    return lightOf(canvas).empty > CUT_OUT ? whole(source, size, 1) : canvas;
  } finally {
    end();
  }
};
