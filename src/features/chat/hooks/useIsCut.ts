import { type RefObject, useLayoutEffect, useRef, useState } from "react";

/**
 * Whether a box that scrolls holds more than it shows, so that it can say so:
 * on a Mac nothing else does, the scroll bar only comes with scrolling.
 * Measured and not guessed, because it depends on the window and the zoom.
 */
export function useIsCut<T extends HTMLElement>(): {
  ref: RefObject<T | null>;
  isCut: boolean;
} {
  const ref = useRef<T>(null);
  const [isCut, setIsCut] = useState(false);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    // Zoom gives heights with fractions, which are rounded one by one.
    const measure = () => setIsCut(box.scrollHeight - box.clientHeight > 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    for (const child of box.children) observer.observe(child);
    return () => observer.disconnect();
  }, []);

  return { ref, isCut };
}
