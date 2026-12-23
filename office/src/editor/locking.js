/* Locks the file for somebody who may edit it, while HQ cannot be reached or the file is
   being loaded again, and frees it afterwards.

   Without closing the cell first, what somebody is typing in it would be gone. When it is
   not known yet whose cell it is, they can type on in that one cell until it is, because
   only then it can be kept. What they typed before and still waits comes first as well:
   played into a locked editor, it was gone.

   All of that waiting ends when the file is free again. It used to go on, and closed the
   cell in which somebody was typing by then: the rest of the word began anew in the same
   cell, over the first half. */

const LOOK_MS = 10;
/** Nobody sees the notice and stops typing in less. Often HQ is back by then. */
const UNSEEN_MS = 1_000;

/** @param isTyping whether a cell is open for typing
    @param isAsking whether it is not known yet whose cell that is, see typing.js
    @param isHolding whether something typed still waits, see heldKeys.js
    @param closeCell takes what is typed in the cell, as Enter would
    @param restrict tells the editor itself
    @returns `set`, and `isNew` for heldKeys.js: what is typed right after the file was
    locked waits, in case it is free again in a moment. Those letters were missing in the
    middle of a word, and nobody was told. */
export function createLocking({
  isTyping,
  isAsking,
  isHolding,
  closeCell,
  restrict,
}) {
  let waiting;
  let isLocked = false;
  let since = 0;
  const tell = (on) => {
    if (on && !isLocked) since = Date.now();
    isLocked = on;
    restrict(on);
  };
  const set = (on) => {
    clearTimeout(waiting);
    if (on && isTyping() && !isAsking()) closeCell();
    if (on && !isLocked && (isTyping() || isHolding()))
      waiting = setTimeout(set, LOOK_MS, true);
    else tell(on);
  };
  return { set, isNew: () => isLocked && Date.now() - since < UNSEEN_MS };
}
