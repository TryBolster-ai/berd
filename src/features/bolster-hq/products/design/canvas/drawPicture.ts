import { drawMark, type Ink, newCanvas } from "../../../markup/drawMarks";
import { type Box, gap, union } from "../../../markup/geometry";
import { boundsOf, linesOf, type Mark } from "../../../markup/marks";
import {
  DEVICES,
  type Device,
  type Layout,
  lookOf,
  REAL_SIZE,
  type Tile,
  tilesOf,
  titleOf,
} from "./layout";
import { mockupDocument } from "./mockupDocument";

/* The picture that goes with a drawing. It is drawn from the layout and not taken from
   the page: a mock-up stands in a closed-off frame, and those come out blank in anything
   that copies the page. */

/** Bigger costs more and AI providers scale it down again. */
const LONGEST = 1600;

export interface Scene {
  layout: Layout;
  marks: Mark[];
  /** The part of the canvas the person sees. */
  visible: Box;
  cssOf: (systemId: string) => string;
  loadPicture: (id: string) => Promise<ImageBitmap>;
  ink: Ink;
}

/** Letters XML does not know, which would make the whole mock-up unreadable. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the ones to find
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

/** A mock-up as a picture. Parsing it runs nothing, and a picture may load nothing, so
    it stays as closed off as it is on the page. */
async function mockupPicture(
  html: string,
  css: string,
  device: Device,
  width: number,
): Promise<HTMLCanvasElement> {
  const real = REAL_SIZE[device];
  // Inside a picture there is no window that gives the page its size.
  const sized = `html { display: block; width: ${real.width}px; height: ${real.height}px; overflow: hidden; }
body { min-height: ${real.height}px; box-sizing: border-box; }`;
  const page = new DOMParser().parseFromString(
    mockupDocument(html.replace(NOT_XML, ""), css, sized),
    "text/html",
  );
  const markup = new XMLSerializer().serializeToString(page.documentElement);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${real.width}" height="${real.height}" viewBox="0 0 ${real.width} ${real.height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const loading = new Image();
    loading.onload = () => resolve(loading);
    loading.onerror = () => reject(new Error("This mock-up cannot be drawn"));
    loading.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const { canvas, ctx } = newCanvas(width, (width * real.height) / real.width);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  // Some browsers lock a canvas that a page was drawn on. Reading it here fails for this
  // mock-up alone. Found out later, it would cost the whole picture.
  ctx.getImageData(0, 0, 1, 1);
  return canvas;
}

function frameOf(ctx: CanvasRenderingContext2D, box: Box, device: Device) {
  ctx.beginPath();
  ctx.roundRect(
    box.x,
    box.y,
    box.width,
    box.height,
    device === "phone" ? 12 : 8,
  );
}

/** Fills the frame from the top, as the page does, and lets the rest fall off. */
function drawCovering(
  ctx: CanvasRenderingContext2D,
  image: ImageBitmap | HTMLCanvasElement,
  box: Box,
) {
  const scale = Math.max(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  ctx.drawImage(
    image,
    box.x + (box.width - width) / 2,
    box.y,
    width,
    image.height * scale,
  );
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  { ink }: Scene,
  tile: Tile,
  device: Device,
  image: ImageBitmap | HTMLCanvasElement | null,
) {
  const box = tile[device];
  ctx.save();
  frameOf(ctx, box, device);
  ctx.fillStyle = ink.card;
  ctx.fill();
  ctx.clip();
  if (image) drawCovering(ctx, image, box);
  else {
    // Its name, so that a mark on it still points at something.
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "center";
    ctx.fillText(
      titleOf(tile),
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.width - 12,
    );
  }
  ctx.restore();
  frameOf(ctx, box, device);
  ctx.strokeStyle = ink.line;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** What the person sees on the canvas with their marks on it, as a PNG. When they moved
    away from a mark, the picture grows to hold it. A mock-up or picture that cannot be
    drawn is left as its name, and the rest goes on. */
export async function drawPicture(
  scene: Scene,
  longest = LONGEST,
): Promise<Blob> {
  const { layout, marks, ink } = scene;
  const part = union([scene.visible, ...marks.map(boundsOf)]);
  const scale = longest / Math.max(part.width, part.height);
  const { canvas, ctx } = newCanvas(part.width * scale, part.height * scale);

  const frames = await Promise.all(
    tilesOf(layout)
      .filter((tile) => gap(tile.box, part) === 0)
      .flatMap((tile) => DEVICES.map((device) => ({ tile, device })))
      .map(async ({ tile, device }) => {
        const look = lookOf(tile, device);
        const image = !look
          ? null
          : await ("picture" in look
              ? scene.loadPicture(look.picture)
              : mockupPicture(
                  look.html,
                  scene.cssOf(look.systemId),
                  device,
                  tile[device].width * scale,
                )
            ).catch(() => null);
        return { tile, device, image };
      }),
  );

  ctx.fillStyle = ink.page;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(-part.x, -part.y);
  ctx.font = `500 12px ${ink.font}`;
  ctx.textBaseline = "alphabetic";
  for (const { tile, device, image } of frames)
    drawFrame(ctx, scene, tile, device, image);
  ctx.fillStyle = ink.text;
  for (const { label, screen } of layout.rows)
    linesOf(screen.name, 16).forEach((line, i) => {
      ctx.fillText(line, label.x, label.y + 14 + i * 16, label.width);
    });
  for (const tile of tilesOf(layout))
    ctx.fillText(
      tile.kind === "live" ? "Live now" : tile.mockup.title,
      tile.box.x,
      tile.box.y + tile.box.height + 20,
      tile.box.width,
    );
  for (const mark of marks) drawMark(ctx, ink, mark);

  const picture = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!picture) throw new Error("The picture came out empty");
  return picture;
}
