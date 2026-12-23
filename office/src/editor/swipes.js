/* On a phone, a finger drawn to the left or right shows the next slide or the one before,
   as in every other program for slides there. Only while the whole slide is on the screen:
   in an enlarged one the finger moves the slide. And only while reading, because in one
   that is being edited it moves what it touches. */

const FAR_ENOUGH = 50;
const LONGEST_MS = 600;
/** Zoomed so that a whole slide fits, in the editor's words. */
const WHOLE = 2;
/** The row of small slides, which a finger scrolls. */
const SMALL_ONES = "#id_panel_thumbnails";

/** @param isOn whether it is a phone, and somebody who only reads */
export function turnBySwipe({ core, frame, isOn }) {
  let from = null;
  const listen = (name, hear) =>
    frame.addEventListener(name, hear, { capture: true, passive: true });

  listen("touchstart", ({ touches, target, timeStamp }) => {
    const isAlone = touches.length === 1 && !target.closest?.(SMALL_ONES);
    const [{ clientX: x, clientY: y }] = touches;
    from = isAlone && isOn() ? { x, y, at: timeStamp } : null;
  });
  listen("touchend", ({ changedTouches, timeStamp }) => {
    if (!from) return;
    const { x, y, at } = from;
    from = null;
    const [{ clientX, clientY }] = changedTouches;
    const far = clientX - x;
    const { WordControl: control } = core;
    if (
      timeStamp - at > LONGEST_MS ||
      Math.abs(far) < FAR_ENOUGH ||
      Math.abs(far) < 2 * Math.abs(clientY - y) ||
      control.m_nZoomType !== WHOLE
    )
      return;
    const { SlideCurrent, SlidesCount } = control.m_oDrawingDocument;
    const next = SlideCurrent + (far < 0 ? 1 : -1);
    if (next >= 0 && next < SlidesCount) control.GoToPage(next);
  });
}
