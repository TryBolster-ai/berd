import { canvasOf } from "./frame";

const WANTED_BYTES = 24_000;
/** The server takes no more. */
const MOST_BYTES = 64 * 1024;
const QUALITIES = [0.8, 0.65, 0.5, 0.35];

const written = (canvas: HTMLCanvasElement, mime: string, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("It could not be drawn")),
      mime,
      quality,
    ),
  );

async function inKind(canvas: HTMLCanvasElement, mime: string) {
  let picture = await written(canvas, mime, QUALITIES[0]);
  // Safari cannot write WebP, and gives a large PNG instead.
  if (picture.type !== mime) return null;
  for (const quality of QUALITIES.slice(1)) {
    if (picture.size <= WANTED_BYTES) break;
    picture = await written(canvas, mime, quality);
  }
  return picture;
}

/** The bytes of a preview: as good as fits in about 20 KB. */
export async function small(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const picture =
    (await inKind(canvas, "image/webp")) ??
    (await inKind(canvas, "image/jpeg"));
  if (!picture || picture.size <= MOST_BYTES) return picture;
  // Something like noise, which nothing makes small. Half as sharp will do.
  const half = {
    width: Math.ceil(canvas.width / 2),
    height: Math.ceil(canvas.height / 2),
  };
  const { canvas: less, pen } = canvasOf(half);
  pen.drawImage(canvas, 0, 0, half.width, half.height);
  return small(less);
}
