import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMine, viewKey } from "../../store/mine";
import { useViewHere } from "../../ViewContext";
import { type Line, linesOf, rowLines } from "./lines";

const HEIGHTS: Record<Line["kind"], number> = {
  row: 36,
  group: 44,
  add: 34,
  totals: 36,
};
const HEAD = 36;
/** In a page a table shows this many, so that a long one does not push the text after
    it out of reach. */
const IN_PAGE = 50;
const NONE: string[] = [];

/** All lines of a table, and those that are on screen now. */
export function useLines(body: RefObject<HTMLElement | null>) {
  const here = useViewHere();
  const { rows, groups, view, databaseId, readOnly, scroller, inPage } = here;
  const closed = useMine((s) => s.closed[viewKey(databaseId, view.id)]) ?? NONE;
  const all = useMemo(
    () => linesOf(rows, groups, closed, !readOnly),
    [rows, groups, closed, readOnly],
  );
  const [most, setMost] = useState(IN_PAGE);
  const lines = useMemo(
    () => (inPage ? cut(all, most) : all),
    [all, inPage, most],
  );
  const own = useMemo(() => rowLines(lines), [lines]);

  // What stands above the table scrolls with it.
  const [above, setAbove] = useState(0);
  useLayoutEffect(() => {
    const el = inPage ? null : scroller;
    const at = body.current;
    if (!el || !at) return;
    const measure = () =>
      setAbove(
        Math.round(
          at.getBoundingClientRect().top -
            el.getBoundingClientRect().top +
            el.scrollTop,
        ),
      );
    measure();
    const watch = new ResizeObserver(measure);
    for (const child of el.children) watch.observe(child);
    return () => watch.disconnect();
  }, [scroller, inPage, body]);

  const window = useVirtualizer({
    enabled: !inPage,
    count: lines.length,
    getScrollElement: () => scroller,
    estimateSize: (i) => HEIGHTS[lines[i].kind],
    getItemKey: (i) => lines[i].key,
    overscan: 10,
    scrollMargin: above,
    scrollPaddingStart: HEAD,
    scrollPaddingEnd: HEAD + 8,
  });
  const items = window.getVirtualItems();
  const latest = useRef(window);
  latest.current = window;

  const shown = !inPage
    ? items.map((i) => ({ line: lines[i.index], index: i.index }))
    : lines.map((line, index) => ({ line, index }));
  return {
    lines,
    rowLines: own,
    shown,
    /** Empty room for what is above and below the screen. */
    before: items.length ? items[0].start - above : 0,
    after: items.length
      ? window.getTotalSize() - (items[items.length - 1].end - above)
      : 0,
    /** Rows that show all of their text are as high as that. */
    measure: view.wrap ? latest.current.measureElement : undefined,
    scrollTo: (index: number) =>
      latest.current.scrollToIndex(index, { align: "auto" }),
    left: all.length - lines.length,
    showMore: () => setMost((n) => n * 4),
  };
}

function cut(lines: Line[], most: number) {
  if (lines.length <= most + 10) return lines;
  const rest = lines.slice(most).filter((l) => l.kind === "add");
  // The button to add a row stays.
  return [...lines.slice(0, most), ...rest.slice(-1)];
}
