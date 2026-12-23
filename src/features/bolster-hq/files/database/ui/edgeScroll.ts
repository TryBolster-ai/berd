/** This close to an edge, things scroll. */
const EDGE = 44;
const FASTEST = 16;

type Axis = "x" | "y";

const canScroll = (el: HTMLElement, axis: Axis) => {
  const style = getComputedStyle(el);
  return axis === "x"
    ? el.scrollWidth > el.clientWidth && /auto|scroll/.test(style.overflowX)
    : el.scrollHeight > el.clientHeight && /auto|scroll/.test(style.overflowY);
};

const scrollerOf = (from: Element | null, axis: Axis) => {
  for (let at = from; at instanceof HTMLElement; at = at.parentElement)
    if (canScroll(at, axis)) return at;
  return null;
};

/** How far something scrolls in one frame with the pointer at `at`. */
const speed = (at: number, from: number, to: number) => {
  const over = Math.min(at - (from + EDGE), 0) + Math.max(at - (to - EDGE), 0);
  return Math.max(-1, Math.min(1, over / EDGE)) * FASTEST;
};

/**
 * Scrolls what someone drags over when they come to its edge, down and sideways: a
 * board is wider than the screen as often as a table is longer.
 *
 * @param from where the drag started, which decides what scrolls. The pointer may be
 *   outside of it by then
 * @param onScroll called after each step, as the pointer is over something else then
 * @returns stops it
 */
export function edgeScroll(
  from: Element,
  point: () => { x: number; y: number },
  onScroll: () => void,
): () => void {
  const [wide, long] = [scrollerOf(from, "x"), scrollerOf(from, "y")];
  let frame = requestAnimationFrame(function step() {
    const { x, y } = point();
    let moved = false;
    if (wide) {
      const box = wide.getBoundingClientRect();
      const before = wide.scrollLeft;
      wide.scrollLeft += speed(x, box.left, box.right);
      moved = wide.scrollLeft !== before;
    }
    if (long) {
      const box = long.getBoundingClientRect();
      const before = long.scrollTop;
      long.scrollTop += speed(y, box.top, box.bottom);
      moved ||= long.scrollTop !== before;
    }
    if (moved) onScroll();
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
