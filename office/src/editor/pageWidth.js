/* A document beside an open panel, and back to the full width.

   A page that is wider than its place is shown smaller, so that the lines do not end behind an
   open panel. With more room it goes back. It never gets smaller than a size that can be
   read, and somebody who picks a zoom keeps it for as long as the file is open.

   On a phone the lines end where the screen does instead, see narrow.js. */

const FULL = 100;
const SMALLEST = 70;

/** Brings the styles for headings back from "More" as soon as there is room for one of them.
    The editor waited for as much room as they had before, so after a panel was closed they
    often stayed away. It keeps the width it finds here. */
export function bringStylesBack(frame) {
  const LEAST = 151;
  frame.document
    .getElementById("slot-field-styles")
    ?.setAttribute("inner-width", LEAST);
}

/** @param frame the window that the editor runs in */
export function keepPageInView(frame) {
  // The part of the editor that shows the pages.
  const view = frame.Asc.editor.WordControl;
  const { body } = frame.document;
  let last = view.m_nZoomValue;

  const fit = () => {
    if (body.classList.contains("hq-narrow")) return;
    if (view.m_nZoomValue !== last) return;
    const whole = view.calculate_zoom_FitToWidth();
    const zoom = Math.max(SMALLEST, Math.min(FULL, whole));
    if (zoom === last) return;
    last = zoom;
    frame.Asc.editor.zoom(zoom);
  };
  // The editor finds out about its new size in the same moment, and has to be first.
  const watcher = new frame.ResizeObserver(() => frame.setTimeout(fit));
  watcher.observe(view.m_oBody.HtmlElement);
}
