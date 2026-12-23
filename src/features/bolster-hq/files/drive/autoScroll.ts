/** This close to the edge of a list, it scrolls. */
const EDGE = 48;
const FASTEST = 18;

const scrollerOf = (el: Element | null): HTMLElement | null => {
  for (let at = el; at instanceof HTMLElement; at = at.parentElement)
    if (
      at.scrollHeight > at.clientHeight &&
      /auto|scroll/.test(getComputedStyle(at).overflowY)
    )
      return at;
  return null;
};

/** How far a list scrolls in one frame with the pointer here. */
export function scrollSpeed(y: number, top: number, bottom: number): number {
  const over = Math.min(y - (top + EDGE), 0) + Math.max(y - (bottom - EDGE), 0);
  return Math.max(-1, Math.min(1, over / EDGE)) * FASTEST;
}

/**
 * Scrolls whatever is under the pointer while someone drags to its edge.
 *
 * @param point where the pointer is now
 * @param onScroll called after each step, because the pointer is over something
 *   else then without having moved
 * @returns stops it
 */
export function autoScroll(
  point: () => { x: number; y: number },
  onScroll: () => void,
): () => void {
  let frame = requestAnimationFrame(function step() {
    const { x, y } = point();
    const list = scrollerOf(document.elementFromPoint(x, y));
    if (list) {
      const { top, bottom } = list.getBoundingClientRect();
      const before = list.scrollTop;
      list.scrollTop += scrollSpeed(y, top, bottom);
      if (list.scrollTop !== before) onScroll();
    }
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
