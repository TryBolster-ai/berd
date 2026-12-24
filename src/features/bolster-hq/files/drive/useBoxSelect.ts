import { type RefObject, useState } from "react";
import { autoScroll } from "../../lib/autoScroll";
import { type Box, boxOf, hitsIn, type Layout } from "./layout";
import { box as boxed, NOTHING } from "./selection";
import { driveActions, useDrive } from "./useDrive";

/** A little movement is still a click. */
const STARTS_AT = 5;

/**
 * Selects files by drawing a box around them with the mouse.
 *
 * It starts on empty space, or on a line of the list outside the name, because a
 * long list has no empty space. Dragging the name moves the file.
 */
export function useBoxSelect(
  content: RefObject<HTMLElement | null>,
  layout: Layout,
  order: string[],
) {
  const [shown, setShown] = useState<Box | null>(null);

  const start = (down: React.PointerEvent) => {
    if (down.button !== 0 || down.pointerType === "touch") return;
    // Places in the list and not on the screen, so it stays right when it scrolls.
    const placeOf = (p: { x: number; y: number }) => {
      const rect = content.current?.getBoundingClientRect();
      return { x: p.x - (rect?.left ?? 0), y: p.y - (rect?.top ?? 0) };
    };
    const adds = down.shiftKey || down.metaKey || down.ctrlKey;
    const before = adds ? useDrive.getState().selection : NOTHING;
    const from = placeOf({ x: down.clientX, y: down.clientY });
    let point = { x: down.clientX, y: down.clientY };
    let stopScroll: (() => void) | null = null;

    const draw = () => {
      const box = boxOf(from, placeOf(point));
      setShown(box);
      driveActions.select(
        boxed(
          before,
          hitsIn(box, layout, order.length).map((i) => order[i]),
        ),
      );
    };
    const move = (e: PointerEvent) => {
      point = { x: e.clientX, y: e.clientY };
      if (!stopScroll) {
        const now = placeOf(point);
        if (Math.hypot(now.x - from.x, now.y - from.y) < STARTS_AT) return;
        stopScroll = autoScroll(() => point, draw);
        document.body.style.userSelect = "none";
      }
      draw();
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (!stopScroll) return;
      stopScroll();
      document.body.style.userSelect = "";
      setShown(null);
      // The click that ends it would select only the last file.
      const stop = (e: MouseEvent) => e.stopPropagation();
      window.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", stop, true), 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return { box: shown, start };
}
