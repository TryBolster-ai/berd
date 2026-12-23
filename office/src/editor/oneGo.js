/* What somebody types in one go is one step for undo.

   With others in the file the editor hands over what was typed every tenth of a second,
   and took each of those pieces for a step of its own. Undo then took back a letter or
   two. Now these pieces are put together, until the person pauses, does something else, or
   it gets long.

   The editor thinks of a step as one stretch of the list of all changes. What others did
   meanwhile lies in between, so here a step can have several `pieces`. */

const PAUSE_MS = 1_000;
const MOST_LETTERS = 60;

/** Changes of a spreadsheet can have the first of these and not the second. */
export const isText = (change) =>
  change.IsContentChange?.() &&
  change.IsAdd?.() &&
  change.GetClass()?.SetCursorPosition;

/** Where the changes of a step are in the list, the oldest first. */
export const piecesOf = (step) => step.pieces ?? [step];
const lengthOf = (step) =>
  piecesOf(step).reduce((sum, { Length }) => sum + Length, 0);

function join(step, { Position, Length }) {
  step.pieces ??= [{ Position: step.Position, Length: step.Length }];
  const newest = step.pieces.at(-1);
  if (newest.Position + newest.Length === Position) newest.Length += Length;
  else step.pieces.push({ Position, Length });
}

/** @param steps gives the editor's list of what this person did: where each one is in the list
    of all changes
    @param isNote whether a change is only the editor's name for the step that follows. It
    changes nothing in the file. */
export function createOneGo({ steps, isNote }) {
  /** The last step, when it was typing. */
  let last = null;
  let endedAt = 0;
  return {
    /** Something was just added to `steps`. */
    added(changes) {
      const step = steps().at(-1);
      const pieces = changes.filter((change) => !isNote(change));
      // In between there may be a correction. The first letter of a sentence becomes a
      // capital that way.
      const isTyping =
        pieces.length > 0 && isText(pieces[0]) && isText(pieces.at(-1));
      const goesOn =
        isTyping &&
        last !== null &&
        steps().at(-2) === last &&
        Date.now() - endedAt < PAUSE_MS &&
        lengthOf(last) + step.Length <= MOST_LETTERS;
      endedAt = Date.now();
      if (goesOn) join(last, steps().pop());
      else last = pieces.length > 0 && isText(pieces.at(-1)) ? step : null;
    },
    /** What comes next is a step of its own. */
    end() {
      last = null;
    },
  };
}
