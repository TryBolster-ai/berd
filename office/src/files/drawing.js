/* Pictures as PNG, which every program can show. */

/** Drawings have no size of their own that matters, so they get enough points to look
    sharp in print. */
const SHARP = 2;
const LARGEST = 2_000;
const SIZE_UNKNOWN = 512;

async function pngOf(width, height, draw) {
  const canvas = new OffscreenCanvas(Math.round(width), Math.round(height));
  draw(canvas.getContext("2d"), canvas);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Any picture the browser can show. Throws when it cannot. */
export async function asPng(blob) {
  const isDrawing = blob.type === "image/svg+xml";
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth || SIZE_UNKNOWN;
    const height = image.naturalHeight || SIZE_UNKNOWN;
    const scale = isDrawing
      ? Math.min(SHARP, LARGEST / Math.max(width, height))
      : 1;
    return await pngOf(width * scale, height * scale, (paper, canvas) =>
      paper.drawImage(image, 0, 0, canvas.width, canvas.height),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** In the place of one that cannot be shown. */
export const noPicture = () =>
  pngOf(640, 400, (paper, { width, height }) => {
    paper.fillStyle = "#efedea";
    paper.fillRect(0, 0, width, height);
    paper.fillStyle = "#5b5558";
    paper.font = "24px sans-serif";
    paper.textAlign = "center";
    paper.fillText("This picture cannot be shown here.", width / 2, 190);
    paper.fillText("It stays in the file as it is.", width / 2, 226);
  });
