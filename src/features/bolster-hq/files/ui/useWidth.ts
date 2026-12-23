import { type RefObject, useLayoutEffect, useRef, useState } from "react";

/** How wide something is, for what a style sheet cannot decide. 0 until it is known. */
export function useWidth<T extends HTMLElement>(): [
  RefObject<T | null>,
  number,
] {
  const box = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = () => setWidth(Math.round(el.clientWidth));
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [box, width];
}
