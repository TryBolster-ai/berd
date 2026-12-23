import { type RefObject, useLayoutEffect, useState } from "react";

/** How wide an element is on screen, kept current. Measured rather than taken from a
    breakpoint, because HQ's sidebar and side panel take a different share of the window
    from one person to the next. `fallback` stands in until it is on screen. */
export function useWidth(ref: RefObject<HTMLElement | null>, fallback: number) {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.offsetWidth || fallback);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [ref, fallback]);
  return width;
}
