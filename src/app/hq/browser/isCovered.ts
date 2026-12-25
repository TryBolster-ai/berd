/** How far apart the points are that are looked at, in pixels. What is smaller can be missed.
    That is why what belongs to the panel's own bars explains itself with a plain `title`,
    which the computer draws above everything. */
const STEP = 48;
/** The panel's edge can be dragged and reaches a little into the page. */
const EDGE = 8;

/** Whether something of HQ lies over this place, such as a dialog, a menu or a message.

    An open menu of HQ switches pointing off for the whole page. Then `html` or `body` is hit
    everywhere, also when the menu is far away, so those two do not count. */
export function isCovered(place: HTMLElement): boolean {
  const { left, top, right, bottom } = place.getBoundingClientRect();
  for (let y = top + EDGE; y <= bottom - EDGE; y += STEP)
    for (let x = left + EDGE; x <= right - EDGE; x += STEP)
      if (isSomethingElse(document.elementFromPoint(x, y), place)) return true;
  return false;
}

const isSomethingElse = (hit: Element | null, place: HTMLElement) =>
  hit !== null &&
  hit !== document.documentElement &&
  hit !== document.body &&
  !place.contains(hit);
