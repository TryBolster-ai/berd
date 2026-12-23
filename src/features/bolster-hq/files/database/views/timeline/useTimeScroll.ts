import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { addDays, startOf, type Zoom } from "../../model";
import { today } from "../../store/clock";
import { dayAt, leftOf, type Scale } from "./scale";

/** Which days of a timeline are on screen, and how to get to others. */
export function useTimeScroll({
  scale,
  zoom,
  inPage,
  scroller,
  own,
}: {
  scale: Scale;
  zoom: Zoom;
  inPage: boolean;
  scroller: HTMLElement | null;
  own: RefObject<HTMLElement | null>;
}) {
  /** What moves sideways: the whole screen, or in a page the timeline itself. */
  const mover = useCallback(
    () => (inPage ? own.current : scroller),
    [inPage, scroller, own],
  );
  const [seen, setSeen] = useState({ from: scale.first, to: scale.first });
  useEffect(() => {
    const el = mover();
    if (!el) return;
    const look = () => {
      // By months, so that most movement changes nothing.
      const from = startOf(dayAt(scale, el.scrollLeft), "month");
      const to = addDays(dayAt(scale, el.scrollLeft + el.clientWidth), 31);
      const first = from < scale.first ? scale.first : from;
      const last = startOf(to, "month");
      setSeen((s) =>
        s.from === first && s.to === last ? s : { from: first, to: last },
      );
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => {
      el.removeEventListener("scroll", look);
      watch.disconnect();
    };
  }, [mover, scale]);

  const goTo = useCallback(
    (day: string, how: ScrollBehavior = "smooth") => {
      const el = mover();
      el?.scrollTo({
        left: Math.max(0, leftOf(scale, day) - el.clientWidth / 4),
        behavior: how,
      });
    },
    [mover, scale],
  );
  // Starts at today, also after another zoom. When the days it covers grow because
  // someone moved a bar, nothing on screen may jump.
  const before = useRef<{ first: string; zoom: Zoom; el: unknown } | null>(
    null,
  );
  useLayoutEffect(() => {
    const el = mover();
    if (!el) return;
    const had = before.current;
    before.current = { first: scale.first, zoom, el };
    if (had?.zoom === zoom && had.el === el)
      el.scrollLeft += leftOf(scale, had.first);
    else goTo(today(), "instant");
  }, [mover, scale, zoom, goTo]);
  // The next view starts at its left.
  useEffect(() => {
    const el = scroller;
    return () => {
      before.current = null;
      if (el) el.scrollLeft = 0;
    };
  }, [scroller]);

  return { seen, goTo };
}
