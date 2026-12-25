import { takePicture } from "@/shared/api/browser";
import { pictureInPlaceOf } from "./useCover";

/** A picture of what the person sees: a page, or a part of HQ's own screen such as a file or
    the design. A page that lies under a message of HQ just now is hidden, so there it is the
    picture that stands in its place. Fails with a sentence when a page does not answer. */
export async function pictureOf(
  shown: { page: string } | { element: HTMLElement },
): Promise<Blob> {
  if ("page" in shown)
    return pictureInPlaceOf(shown.page) ?? takePicture(shown);
  const { left, top, right, bottom } = shown.element.getBoundingClientRect();
  // What is scrolled out of the window is on nobody's screen.
  const x = Math.max(0, left);
  const y = Math.max(0, top);
  const width = Math.min(window.innerWidth, right) - x;
  const height = Math.min(window.innerHeight, bottom) - y;
  return takePicture({ part: { x, y, width, height } });
}
