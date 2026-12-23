import { edgeScroll } from "./edgeScroll";

/* Dragging rows, columns, cards and options with the pointer. Not the browser's own
   drag and drop, which the Windows app cannot have together with files that are dropped
   from the computer. Everything that can be dragged can also be moved with a menu or
   the keyboard. */

/** Where something would land, and what shows it. */
export interface Landing<T> {
  spot: T;
  /** A line between two things, or a box around the one it goes in. In the window. */
  mark?: { left: number; top: number; width: number; height: number };
  /** The mark is a box and not a line. */
  isBox?: boolean;
}

export interface Dragging<T> {
  /** What follows the pointer. A picture of it, so it can be anywhere on screen. */
  look: HTMLElement;
  landing: (x: number, y: number) => Landing<T> | null;
  onDrop: (spot: T) => void;
  /** For what looks different while it is dragged. */
  onStart?: () => void;
  onEnd?: () => void;
}

/** A little movement is still a click. */
const STARTS_AT = 5;
/** A finger that stays this long drags. One that moves before scrolls. */
const HOLD_MS = 280;

const root = () => document.querySelector(".bolster-hq-root") ?? document.body;

const box = (className: string) => {
  const el = document.createElement("div");
  el.className = className;
  el.setAttribute("aria-hidden", "true");
  root().append(el);
  return el;
};

/** Call when the pointer goes down. Nothing happens until it moves, so the same thing
    can be clicked. */
export function startDrag<T>(down: React.PointerEvent, plan: Dragging<T>) {
  if (down.button !== 0) return;
  const from = { x: down.clientX, y: down.clientY };
  const isTouch = down.pointerType === "touch";
  let point = from;
  let stop: (() => void) | null = null;

  const look = () => show(plan.landing(point.x, point.y));
  let show = (_: Landing<T> | null) => {};

  const begin = () => {
    const { left, top, width } = plan.look.getBoundingClientRect();
    const ghost = box("b-db-ghost");
    ghost.style.width = `${Math.min(width, 320)}px`;
    ghost.append(plan.look.cloneNode(true));
    const mark = box("b-db-mark");
    show = (at) => {
      const x = Math.min(point.x - from.x + left, window.innerWidth - 60);
      ghost.style.transform = `translate(${x}px, ${point.y - from.y + top}px)`;
      mark.hidden = !at?.mark;
      if (!at?.mark) return;
      mark.classList.toggle("is-box", Boolean(at.isBox));
      for (const side of ["left", "top", "width", "height"] as const)
        mark.style[side] = `${at.mark[side]}px`;
    };
    const stopScroll = edgeScroll(plan.look, () => point, look);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";
    plan.onStart?.();
    stop = () => {
      stopScroll();
      ghost.remove();
      mark.remove();
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      plan.onEnd?.();
    };
    look();
  };

  const hold = isTouch ? setTimeout(begin, HOLD_MS) : undefined;
  const move = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    point = { x: e.clientX, y: e.clientY };
    if (!stop) {
      if (Math.hypot(point.x - from.x, point.y - from.y) < STARTS_AT) return;
      if (isTouch) return end();
      begin();
    }
    look();
  };
  const up = () => {
    const dragged = stop !== null;
    // Once more, because others may have moved what is under the pointer.
    const at = dragged ? plan.landing(point.x, point.y) : null;
    end();
    if (!dragged) return;
    ignoreNextClick();
    if (at) plan.onDrop(at.spot);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !stop) return;
    e.stopPropagation();
    window.addEventListener("pointerup", ignoreNextClick, { once: true });
    end();
  };
  // While a finger drags, it does not scroll.
  const touch = (e: TouchEvent) => stop && e.preventDefault();
  function end() {
    clearTimeout(hold);
    stop?.();
    stop = null;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("touchmove", touch);
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", end);
  window.addEventListener("keydown", key, true);
  window.addEventListener("touchmove", touch, { passive: false });
}

/** Letting go of something is not a click on what is under it. */
function ignoreNextClick() {
  const stop = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

/**
 * Where in a list something would land.
 *
 * @param items the things in it, in their order
 * @returns the one it goes in front of, or null for the end
 */
export function landingIn(
  items: HTMLElement[],
  axis: "x" | "y",
  at: number,
): Landing<HTMLElement | null> | null {
  if (items.length === 0) return null;
  const boxes = items.map((el) => el.getBoundingClientRect());
  const found = boxes.findIndex((b) =>
    axis === "x" ? at < b.left + b.width / 2 : at < b.top + b.height / 2,
  );
  const next = found < 0 ? null : items[found];
  const b = found < 0 ? boxes[boxes.length - 1] : boxes[found];
  const edge =
    axis === "x" ? (next ? b.left : b.right) : next ? b.top : b.bottom;
  return {
    spot: next,
    mark:
      axis === "x"
        ? { left: edge - 1, top: b.top, width: 2, height: b.height }
        : { left: b.left, top: edge - 1, width: b.width, height: 2 },
  };
}

/**
 * Drags one of a list to another place in it. The things in the list say who they are
 * with data-item.
 */
export function dragInList(
  down: React.PointerEvent,
  {
    list,
    look,
    axis,
    onMove,
  }: {
    list: HTMLElement;
    look: HTMLElement;
    axis: "x" | "y";
    onMove: (before: string | null) => void;
  },
) {
  startDrag<string | null>(down, {
    look,
    landing: (x, y) => {
      const items = [
        ...list.querySelectorAll<HTMLElement>("[data-item]"),
      ].filter((el) => el.closest("[data-list]") === list);
      const found = landingIn(items, axis, axis === "x" ? x : y);
      return found && { ...found, spot: found.spot?.dataset.item ?? null };
    },
    onDrop: onMove,
  });
}
