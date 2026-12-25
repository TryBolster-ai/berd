import { type RefObject, useLayoutEffect } from "react";
import type { Spot } from "@/shared/api/browser";
import { placePage, spotOf } from "./spots";

/** How wide the screen is that `Computer width` stands for, in pixels. Websites show their
    wide layout from there on. */
const COMPUTER_WIDTH = 1280;

/** Keeps a page over a place in HQ while that is mounted, and puts it away afterwards. The
    page lies on top of HQ and does not know what moves there, so the place is measured with
    every frame: the panel's edge, a line above the page and the window all move it. Only
    what is different is sent. */
export function usePlace(
  id: string,
  place: RefObject<HTMLElement | null>,
  { isWide, isHidden }: { isWide: boolean; isHidden: boolean },
) {
  useLayoutEffect(() => {
    let frame = 0;
    const look = () => {
      const spot = spotIn(place.current, isWide, isHidden);
      if (!isSame(spot, spotOf(id))) void placePage(id, spot);
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [id, place, isWide, isHidden]);

  useLayoutEffect(() => () => void placePage(id, "away"), [id]);
}

function spotIn(
  place: HTMLElement | null,
  isWide: boolean,
  isHidden: boolean,
): Spot {
  const rect = place?.getBoundingClientRect();
  // It is there but takes no room, as when what is around it is switched off.
  if (!rect || rect.width < 1 || rect.height < 1) return "away";
  if (isHidden) return "covered";
  const { x, y, width, height } = rect;
  // In a panel that is wider than that the page already has its wide layout.
  const zoom = isWide ? Math.min(1, width / COMPUTER_WIDTH) : 1;
  return { at: { x, y, width, height, zoom } };
}

const isSame = (a: Spot, b: Spot) => JSON.stringify(a) === JSON.stringify(b);
