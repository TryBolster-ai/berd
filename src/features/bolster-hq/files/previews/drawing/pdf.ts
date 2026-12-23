import { type LocalEngine, localEngine } from "@embedpdf/engine";
import type {
  LocalPageHandle,
  PageLayout,
} from "@embedpdf/engine-core/runtime";
import { canvasOf, fill } from "./frame";
import type { Draw } from "./types";

/** An engine never gives its memory back, so one that nobody needs is ended. */
const IDLE_MS = 20_000;
/** A page a hundred times as tall as it is wide keeps its icon. */
const MOST_DOTS = 8_000_000;

let engine: LocalEngine | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
function end() {
  clearTimeout(idle);
  void engine?.destroy();
  engine = null;
}

/**
 * The top of the first page, with what people wrote on it. It is the engine of the
 * editor, in a worker of its own, so that a hard one slows nothing down here.
 *
 * One with a password cannot be read, and shows its icon.
 */
export const drawPdf: Draw = async ({ data, signal }) => {
  if (!data) return null;
  const bytes = await data.arrayBuffer();
  clearTimeout(idle);
  // An engine that is stuck in one PDF would hold up every other one.
  signal.addEventListener("abort", end);
  engine ??= localEngine();
  try {
    const pdf = await engine.open({ kind: "bytes", bytes });
    try {
      const [first] = (await pdf.pages.list()).pages;
      return first ? await topOf(pdf.page(first.ref), first) : null;
    } finally {
      void pdf.close();
    }
  } finally {
    signal.removeEventListener("abort", end);
    clearTimeout(idle);
    idle = setTimeout(end, IDLE_MS);
  }
};

async function topOf(page: LocalPageHandle, { size, rotation }: PageLayout) {
  // Turned the way it is read. A scanner often leaves that to a note in the PDF.
  const isTurned = rotation % 180 !== 0;
  const shown = isTurned
    ? { width: size.height, height: size.width }
    : { width: size.width, height: size.height };
  const kept = fill(shown, { enlarge: true });
  const { data, width, height } = await page.render.raw({
    rotation,
    viewport: { kind: "width", width: Math.round(shown.width * kept.scale) },
    maxOutputPixels: MOST_DOTS,
  });
  const { canvas, pen } = canvasOf({
    width: kept.width,
    height: Math.min(kept.height, height),
  });
  const dots = new ImageData(new Uint8ClampedArray(data), width, height);
  pen.putImageData(dots, Math.round((kept.width - width) / 2), 0);
  return canvas;
}
