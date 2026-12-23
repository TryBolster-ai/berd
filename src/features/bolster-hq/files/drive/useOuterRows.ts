import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";

/** Drawn above and below what is on the screen. */
const EXTRA_ROWS = 10;

const scrollerOf = (list: HTMLElement | null) =>
  list?.closest<HTMLElement>(".overflow-y-auto") ?? null;

/**
 * Draws only the lines that are on the screen, for a list inside something longer
 * that scrolls as a whole, such as the sidebar. What is above the list can grow
 * and shrink, so its place is measured again when that happens.
 */
export function useOuterRows(
  list: RefObject<HTMLElement | null>,
  count: number,
  rowHeight: number,
) {
  const [above, setAbove] = useState(0);
  const measure = useCallback(() => {
    const scroller = scrollerOf(list.current);
    if (!scroller || !list.current) return;
    const top =
      list.current.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;
    setAbove(Math.round(top));
  }, [list]);
  useLayoutEffect(measure);
  useEffect(() => {
    const scroller = scrollerOf(list.current);
    if (!scroller) return;
    const watch = new ResizeObserver(measure);
    for (const part of scroller.children) watch.observe(part);
    return () => watch.disconnect();
  }, [list, measure]);

  const rows = useVirtualizer({
    count,
    getScrollElement: () => scrollerOf(list.current),
    estimateSize: () => rowHeight,
    overscan: EXTRA_ROWS,
    scrollMargin: above,
  });
  return {
    height: rows.getTotalSize(),
    show: rows.scrollToIndex,
    lines: rows
      .getVirtualItems()
      .map((v) => ({ index: v.index, top: v.start - above })),
  };
}
