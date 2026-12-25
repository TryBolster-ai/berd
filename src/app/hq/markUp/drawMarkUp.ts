import {
  drawMark,
  type Ink,
  newCanvas,
} from "@/features/bolster-hq/markup/drawMarks";
import type { Mark } from "@/features/bolster-hq/markup/marks";

/** Bigger costs more, and AI providers scale it down again. */
const LONGEST = 2000;
/** A screen full of photos is far smaller as a JPEG. Everything else stays a PNG, which
    keeps small letters sharp. */
const MAX_PNG = 2 * 1024 * 1024;

/** The picture with the numbered marks on it, as a file for the message box. */
export async function drawMarkUp(
  picture: Blob,
  marks: Mark[],
  ink: Ink,
): Promise<File> {
  const image = await createImageBitmap(picture);
  const scale = Math.min(1, LONGEST / Math.max(image.width, image.height));
  const { canvas, ctx } = newCanvas(image.width * scale, image.height * scale);
  ctx.scale(scale, scale);
  // A page that sets no colour is see-through, which a JPEG would turn black.
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, image.width, image.height);
  ctx.drawImage(image, 0, 0);
  image.close();
  marks.forEach((mark, i) => {
    drawMark(ctx, ink, mark, i + 1);
  });

  const as = (type: string, quality?: number) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (made) =>
          made
            ? resolve(made)
            : reject(new Error("The picture came out empty")),
        type,
        quality,
      ),
    );
  const png = await as("image/png");
  if (png.size <= MAX_PNG)
    return new File([png], "mark-up.png", { type: "image/png" });
  const jpeg = await as("image/jpeg", 0.85);
  return new File([jpeg], "mark-up.jpg", { type: "image/jpeg" });
}
