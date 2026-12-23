/* Keys that were pressed at a moment when the editor would drop them.

   When something of another person or of an agent comes in, the editor first fetches the
   fonts and pictures in it, and takes no keys until those are there. Whoever was typing
   lost a few letters each time. The same happened during an undo.

   Now such a key waits, and everything typed after it as well, so all of it arrives in
   the right order a moment later. Mouse clicks are left alone: a person sees that nothing
   happened and clicks again. So are copying and pasting, which a browser only allows
   while the key is down. */

const SOON_MS = 5;
/** Where the editor listens. Fields of dialogs have nothing to wait for. */
const EDITOR = "area_id";
const NAMED =
  /^(Enter|Tab|Escape|Backspace|Delete|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right)|F2)$/;
const CLIPBOARD = /^[cxv]$/i;

const isCommand = (e) => e.metaKey || (e.ctrlKey && !e.altKey);
export const isLetter = (e) => !isCommand(e) && [...e.key].length === 1;
export const isUndo = (e) => isCommand(e) && /^[zy]$/i.test(e.key);
const isKnown = (e) =>
  isLetter(e) ||
  NAMED.test(e.key) ||
  (isCommand(e) && [...e.key].length === 1 && !CLIPBOARD.test(e.key));

/** @param core the editor, see engine.js
    @param mustWait whether the editor would drop this key now
    @param isRefused whether this key belongs to something that is not kept anyway
    @param onWaiting called again and again while keys wait
    @returns `isHolding`, `first` for the key that has waited longest, and `letGo` for when
    there is no more time to wait: the file is about to be closed, and what was typed goes
    into a copy. Without it the words that somebody typed after the first cell, while HQ
    could not be reached, were gone. */
export function holdKeys({
  core,
  frame,
  mustWait,
  isRefused = () => false,
  onWaiting = () => {},
}) {
  /** In the order they were pressed. */
  const held = [];
  const press = (e) => {
    if (isRefused(e)) return;
    if (isLetter(e)) core.asc_enterText([e.key.codePointAt(0)]);
    else e.target.dispatchEvent(new frame.KeyboardEvent("keydown", e));
  };
  const goOn = () => {
    // Each of them can make the next one wait.
    while (held.length > 0 && !mustWait(held[0])) press(held.shift());
    if (held.length === 0) return;
    onWaiting();
    setTimeout(goOn, SOON_MS);
  };
  frame.addEventListener(
    "keydown",
    (e) => {
      // Not the ones from above, nor the letters of a word in Japanese or Chinese that
      // is still being put together.
      if (!e.isTrusted || e.isComposing || e.target.id !== EDITOR) return;
      if (!isKnown(e)) return;
      const isLost = held.length === 0 && isRefused(e);
      if (held.length === 0 && !isLost && !mustWait(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (isLost) return;
      held.push(e);
      if (held.length === 1) setTimeout(goOn, SOON_MS);
    },
    true,
  );
  return {
    isHolding: () => held.length > 0,
    first: () => held[0] ?? null,
    letGo() {
      while (held.length > 0) press(held.shift());
    },
  };
}
