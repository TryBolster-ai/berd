/* The editors on a phone. They are made for a desk. So the frame leaves out what does not
   fit, see office/src/editor/narrow.js, and a file opens to read: a finger that scrolls
   must not move a picture or bring up the keyboard. "Edit" is a button of HQ. */

/** As everywhere else in HQ. A tablet gets the editors as they are. */
const PHONE = "(max-width: 767px)";

export const isPhone = () => window.matchMedia(PHONE).matches;

/** Says it now and each time it changes, as when a window is made small.
    @returns what ends it */
export function followPhone(tell: (isPhone: boolean) => void) {
  const query = window.matchMedia(PHONE);
  const say = () => tell(query.matches);
  query.addEventListener("change", say);
  say();
  return () => query.removeEventListener("change", say);
}
