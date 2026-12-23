import { type UIEvent, useEffect, useRef } from "react";

/* Back goes to where someone was reading, as on any website. A file is drawn again when
   it opens, so the browser cannot do that itself, and following a link on a long page
   and coming back used to mean looking for the place again. Opening a file in any other
   way starts at its top. */

/** How far down each file was, until HQ is loaded again. */
const places = new Map<string, number>();
let wanted: string | null = null;

/** Called for the back and forward buttons, before the file shows. */
export const cameBack = (fileId: string) => {
  wanted = fileId;
};

/** A long page arrives bit by bit. After this it is not going to be that long again. */
const PATIENCE_MS = 5_000;
const THEIR_OWN = ["wheel", "pointerdown", "keydown"];

/** What scrolls a file, and not one of the small boxes in it. */
const isWhole = (el: Element, area: Element) =>
  el.clientHeight > area.clientHeight / 2 &&
  el.scrollHeight > el.clientHeight + 1;

/** Goes to where they were as soon as the file is that long, unless they move first. */
function goTo(top: number, area: HTMLElement) {
  const until = performance.now() + PATIENCE_MS;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const kind of THEIR_OWN) window.removeEventListener(kind, stop, true);
  };
  const look = () => {
    const scroller = [...area.querySelectorAll(".b-scroll")].find(
      (el) => isWhole(el, area) && el.scrollHeight - el.clientHeight >= top,
    );
    if (scroller) scroller.scrollTop = top;
    if (scroller || performance.now() > until) return stop();
    frame = requestAnimationFrame(look);
  };
  for (const kind of THEIR_OWN) window.addEventListener(kind, stop, true);
  frame = requestAnimationFrame(look);
  return stop;
}

/** For the element around the editor of a file. */
export function useScrollPlace(fileId: string) {
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = wanted === fileId ? places.get(fileId) : undefined;
    // Later, because React runs this twice while HQ is being built.
    setTimeout(() => {
      wanted = null;
    });
    return top && area.current ? goTo(top, area.current) : undefined;
  }, [fileId]);
  return {
    ref: area,
    onScrollCapture: (e: UIEvent<HTMLDivElement>) => {
      const target = e.target as Element;
      if (isWhole(target, e.currentTarget))
        places.set(fileId, target.scrollTop);
    },
  };
}
