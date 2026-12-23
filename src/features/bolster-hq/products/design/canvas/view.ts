import type { Box, Point } from "./geometry";

/** What part of the canvas is on screen: a canvas point is drawn at point × zoom + x, y. */
export interface View extends Point {
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

export const START: View = { x: 0, y: 0, zoom: 1 };

/** Frames are drawn at a fifth of their real size, so real size is about 500%. */
const SMALLEST = 0.2;
const LARGEST = 5;

export const toCanvas = (view: View, at: Point): Point => ({
  x: (at.x - view.x) / view.zoom,
  y: (at.y - view.y) / view.zoom,
});

/** Zooms while the point under the pointer or between the fingers stays where it is. */
export function zoomAt(view: View, zoom: number, at: Point): View {
  const next = Math.min(LARGEST, Math.max(SMALLEST, zoom));
  const { x, y } = toCanvas(view, at);
  return { zoom: next, x: at.x - x * next, y: at.y - y * next };
}

export const moveBy = (view: View, by: Point): View => ({
  ...view,
  x: view.x + by.x,
  y: view.y + by.y,
});

export const visiblePart = (view: View, size: Size): Box => ({
  ...toCanvas(view, { x: 0, y: 0 }),
  width: size.width / view.zoom,
  height: size.height / view.zoom,
});

/** Fills the space with one thing on the canvas, with some air around it. */
export function fitTo(box: Box, size: Size): View {
  const air = 32;
  const zoom = Math.min(
    LARGEST,
    Math.max(
      SMALLEST,
      Math.min(
        (size.width - air * 2) / box.width,
        (size.height - air * 2) / box.height,
      ),
    ),
  );
  return {
    zoom,
    x: (size.width - box.width * zoom) / 2 - box.x * zoom,
    y: (size.height - box.height * zoom) / 2 - box.y * zoom,
  };
}

/** Moves only when the box is not all in view, and then puts it in the middle. */
export function bringIntoView(view: View, box: Box, size: Size): View {
  const seen = visiblePart(view, size);
  if (
    box.x >= seen.x &&
    box.y >= seen.y &&
    box.x + box.width <= seen.x + seen.width &&
    box.y + box.height <= seen.y + seen.height
  )
    return view;
  return {
    zoom: view.zoom,
    x: size.width / 2 - (box.x + box.width / 2) * view.zoom,
    y: size.height / 2 - (box.y + box.height / 2) * view.zoom,
  };
}
