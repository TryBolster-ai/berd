import { HQ_PICTURE } from "../../features/inline/common/pictures";

/**
 * The band at the top of a page. `file.cover` holds one of:
 *
 * - `gradient:<name>`: one of GRADIENTS, which are CSS and look right in light and dark.
 * - `hq-file:<id>?y=<0-100>`: a picture that is a file in the page. `y` is the part of
 *   its height that stays in view, 50 when it is not there.
 *
 * Anything else shows no cover, so that a form added later does no harm here.
 */
export type Cover =
  | { is: "gradient"; name: string }
  | { is: "picture"; src: string; y: number };

export const GRADIENTS = [
  "sand",
  "dawn",
  "blueprint",
  "sky",
  "moss",
  "lilac",
  "clay",
  "graphite",
] as const;

export function readCover(cover: string | null): Cover | null {
  if (!cover) return null;
  if (cover.startsWith("gradient:")) {
    const name = cover.slice("gradient:".length);
    return GRADIENTS.some((g) => g === name) ? { is: "gradient", name } : null;
  }
  if (!cover.startsWith(HQ_PICTURE)) return null;
  const [src, rest] = cover.split("?");
  const said = new URLSearchParams(rest).get("y");
  const y = said === null ? Number.NaN : Number(said);
  return {
    is: "picture",
    src,
    y: Number.isFinite(y) ? Math.min(100, Math.max(0, y)) : 50,
  };
}

export const gradientCover = (name: string) => `gradient:${name}`;
export const pictureCover = (src: string, y = 50) =>
  `${src}?y=${Math.round(y)}`;

/** The way to a picture's new place while it is dragged. Nothing moves when the whole
    picture is in view already. */
export function dragTo(
  y: number,
  by: number,
  { picture, band }: { picture: number; band: number },
) {
  const hidden = picture - band;
  if (hidden <= 0) return y;
  return Math.min(100, Math.max(0, y - (by / hidden) * 100));
}
