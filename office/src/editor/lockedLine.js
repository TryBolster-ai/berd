import { isLetter } from "./heldKeys.js";

/* Typing in a line of a document at the moment when an agent, or somebody else, changes it.

   The line then belongs to them until their change has arrived, which is a blink. The
   editor took no letters in that time and said nothing, so "long sentence" became
   "lonentence". Now the letters wait for the line, see heldKeys.js.

   When it takes longer, for example because the other person has a window open for
   something in that line, the editor is left to do what it always did: nothing. Letters
   that turn up much later would be worse. */

const PATIENCE_MS = 3_000;
const CHANGES = /^(Enter|Tab|Backspace|Delete)$/;

/** @param document the one that is open in the editor
    @returns whether a key has to wait */
export function waitForLine(document) {
  let since = 0;
  return (e) => {
    const lock = document.GetCurrentParagraph()?.Lock;
    if (!lock?.Is_Locked()) {
      since = 0;
      return false;
    }
    since ||= Date.now();
    return (
      (isLetter(e) || CHANGES.test(e.key)) && Date.now() - since < PATIENCE_MS
    );
  };
}
