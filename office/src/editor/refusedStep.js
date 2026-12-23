/* Takes back a step in a document or on a slide that somebody else was first with.

   To make a line bold, the editor asks HQ whose line it is and makes it bold at once.
   When the answer is no, it presses its own undo. While others are there, undo stands for
   something else, see undo.js: whatever was not sent yet goes back in one go. So the
   words went too that somebody had typed just before, and after HQ was away for a moment
   those were whole sentences. When the step had changed nothing, undo took back something
   from long ago.

   Now only what was done since the question goes back. Nothing is sent and no key gets
   through between the question and the answer, so that is the step and nothing else. */

/** Before undo.js, which puts something else in the place of the undo that this needs.
    @param document what the editor presses undo on
    @param together what the editor keeps about other people's changes
    @param history what was done here and is not sent yet */
export function mendRefusedStep({ document, together, history }) {
  const undoLast = document.Document_Undo;
  const ask = together.OnEnd_CheckLock;
  const answer = together.OnCallback_AskLock;
  const newest = () => history.Points[history.Index];
  let before;

  together.OnEnd_CheckLock = (...args) => {
    // The editor puts letters together to one point before it begins the next. Later on
    // that would look like something new.
    while (history.CheckUnionLastPoints());
    before = newest();
    return ask.apply(together, args);
  };
  const takeBack = () => {
    while (history.Can_Undo() && newest() !== before) undoLast.call(document);
  };
  together.OnCallback_AskLock = (said) => {
    const undo = document.Document_Undo;
    document.Document_Undo = takeBack;
    try {
      answer.call(together, said);
    } finally {
      document.Document_Undo = undo;
    }
  };
}
