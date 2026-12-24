import { autoScroll } from "./autoScroll";

export interface Point {
  x: number;
  y: number;
}

/** A little movement is still a click. */
const STARTS_AT = 5;

/**
 * Follows the pointer after it went down on something that can be dragged. Nothing
 * happens until it moves.
 *
 * It does not use the browser's own drag and drop: the Windows app cannot have that
 * and files dropped from the computer at the same time. Touch is left alone, because
 * there a finger scrolls, so what can be dragged needs a menu that does the same.
 *
 * @param on.start when it really moves. False leaves it at that
 * @param on.move also when something scrolls under the pointer
 * @param on.end always, after `drop` too, and alone when Escape was pressed
 */
export function pointerDrag(
  down: React.PointerEvent,
  on: {
    start: (at: Point) => boolean;
    move: (at: Point) => void;
    drop: () => void;
    end: () => void;
  },
) {
  if (down.button !== 0 || down.pointerType === "touch") return;
  const from = { x: down.clientX, y: down.clientY };
  let at = from;
  let stopScroll: (() => void) | null = null;

  const move = (e: PointerEvent) => {
    at = { x: e.clientX, y: e.clientY };
    if (!stopScroll) {
      if (Math.hypot(at.x - from.x, at.y - from.y) < STARTS_AT) return;
      if (!on.start(at)) return stop();
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      stopScroll = autoScroll(
        () => at,
        () => on.move(at),
      );
    }
    on.move(at);
  };
  const up = () => {
    if (stopScroll) {
      ignoreNextClick();
      on.drop();
    }
    stop();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !stopScroll) return;
    e.stopPropagation();
    ignoreNextClick();
    stop();
  };
  const stop = () => {
    stopScroll?.();
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("keydown", key, true);
    on.end();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", stop);
  window.addEventListener("keydown", key, true);
}

/** Letting go of something is not a click on what is under it. */
function ignoreNextClick() {
  const stop = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  // The browser sends none when it was let go over something else.
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}
