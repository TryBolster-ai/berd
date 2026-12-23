import { createOneGo, isText, piecesOf } from "./oneGo.js";
import { oneByOne } from "./presses.js";

/* Undo and redo while others have the file open as well.

   Somebody who edits alone has the editor's own undo and redo. As soon as a second
   person edits, undo becomes something else: the editor works out what would take back
   the person's last change on top of everything others did since, and sends that as a new
   change. It has no redo for that and greys the button out. This adds one.

   Redo is an undo of that new change, worked out by the editor in the same way. So the
   others get it as an ordinary change, and it cannot make two people see something
   different. As anywhere, there is nothing to redo any more once the person has changed
   something else.

   For the editor to count right in later undos, an undone change and the one that took
   it back are marked: together they did nothing, so both are passed over.

   Undo takes as long as the way to HQ's server and back. The editor drops what is
   pressed meanwhile, so "undo, undo, undo" took back one thing. Now the others wait for
   their turn, and what is typed after them waits for all of them.

   It also mends five mistakes in the editor's undo. The first three made people see
   different things in the same file from then on.

   When two people delete the same letters at the same moment, only one of them really
   does. The other one's undo brought the letters back, but only on their own screen. Now
   it brings back nothing, as somebody else deleted them too.

   In a sheet somebody else may be typing in the very cell that undo would change. Both
   then saw a different number in it. Now undo asks for its cells first, like typing does,
   and when they are taken it changes nothing and says so.

   Undo has to ask HQ first, which takes a moment. Letters that were not sent by then were
   not counted when working out where the undone change is by now. Now they are sent
   first. Whatever changed after undo was pressed stays.

   For letters that were not sent yet the editor used its undo for somebody alone. That
   took back the last one or two of a word, and the rest of the word stayed. Now they are
   sent first as well, and go back with the rest of what was typed in one go.

   Before it undoes something, the editor takes in what others did. When that needed a
   moment, for example for a font, it undid nothing and never sent anything again. Now it
   waits.

   Between pressing undo and doing it, the editor holds a lock. In documents, an answer
   about a line that arrives in that moment gives the lock back, and the undo was never
   done. Now it is taken again. In sheets this lock does nothing, see undoAndCells.js. */

/** Somebody else had deleted those letters already. */
const didNothing = (change) =>
  change.IsContentChange?.() &&
  (change.UseArray ? change.PosArray[0] : change.Pos) === false;

/** @param core the editor, see engine.js
    @param document what the undo and redo keys work on
    @param names its functions for these keys: {undo, redo}
    @param together what the editor keeps about other people's changes
    @param hasUnsent whether something here was not handed over yet
    @param hasUnread whether something of others is not in the file here yet
    @param takeIn puts that in
    @param isKept whether a change is one that nobody ever wants to take back
    @param isNote see oneGo.js
    @param takeCells asks for what these changes are about, see cells.js
    @param onTaken somebody else had those, so nothing was undone
    @returns `isUndoing`: an undo or redo was pressed and is not done yet. What is typed
    has to wait for all of them, or a word would go back that was typed after pressing undo.
    `giveUp` is for when there is no more time for that, see `sendNow` in engine.js. */
export function mendUndo({
  core,
  document,
  names,
  together,
  hasUnsent,
  hasUnread,
  takeIn,
  isKept,
  isNote,
  takeCells,
  onTaken,
}) {
  const history = together.CoHistory;
  const {
    UndoOwnPoint,
    GetReverseOwnChanges,
    AddOwnChanges,
    CommuteContentChange,
  } = history;
  const { PostUndo } = together;
  /** What was undone, the last one at the end: where the change that took it back is. */
  let undone = [];
  /** Whether the undo that the editor is about to do is a redo. */
  let isRedo = false;
  let wasRedo = false;
  /** How many of the changes were made after undo was pressed. */
  let later = 0;
  /** Whether what was not sent yet when undo does its work was there when it was pressed. */
  let isFromBefore = false;
  let isInBetween = false;
  const oneGo = createOneGo({ steps: () => history.OwnRanges, isNote });
  /** Whether what undo will change is ours for the moment: "no", "asked" or "yes". */
  let reserved = "no";

  const isTogether = () => together.Is_Fast() && !together.Is_SingleUser();
  const canRedo = () => isTogether() && undone.length > 0;

  const mark = (step, isNothing) => {
    for (const { Position, Length } of piecesOf(step))
      for (let i = 0; i < Length; i++)
        history.Changes[Position + i]?.SetReverted(isNothing);
  };
  /** Takes back a change, and says where the change that did it is. */
  const takeBack = (range) => {
    const Position = history.Changes.length;
    history.OwnRanges.push(range);
    const changes = UndoOwnPoint.call(history);
    return {
      changes,
      range: { Position, Length: history.Changes.length - Position },
    };
  };

  // Moves a change past what others did since. No means that nothing is left of it.
  history.CommuteContentChange = (change, ...rest) =>
    !didNothing(change) && CommuteContentChange.call(history, change, ...rest);

  // The newest piece first. What is worked out for it counts for the ones before.
  history.GetReverseOwnChanges = () =>
    piecesOf(history.OwnRanges.pop())
      .toReversed()
      .flatMap((piece) => {
        // The editor takes it off the list again.
        history.OwnRanges.push(piece);
        return GetReverseOwnChanges.call(history);
      })
      .filter((change) => !isKept(change));

  history.UndoOwnPoint = () => {
    oneGo.end();
    const again = isRedo ? undone.pop() : null;
    // Letters typed after pressing redo: there is nothing to redo any more.
    if (isRedo && !again) {
      isRedo = false;
      later = 0;
      return [];
    }
    isRedo = false;
    wasRedo = Boolean(again);
    if (again) {
      const { changes, range } = takeBack(again.by);
      mark(again.first, false);
      // It can be undone again, like any change of this person.
      if (range.Length)
        history.OwnRanges.push({ ...range, first: again.first });
      return changes;
    }
    const [last, ...after] = history.OwnRanges.splice(-1 - later);
    later = 0;
    if (!last) return UndoOwnPoint.call(history);
    const first = last.first ?? last;
    const { changes, range } = takeBack(last);
    mark(first, true);
    history.OwnRanges.push(...after);
    if (range.Length) undone.push({ first, by: range });
    return changes;
  };
  history.AddOwnChanges = (changes, cut) => {
    AddOwnChanges.call(history, changes, cut);
    if (changes.length === 0) return;
    undone = [];
    const isLater = isInBetween && !isFromBefore;
    if (isLater) later++;
    if (isLater || cut !== null) oneGo.end();
    else oneGo.added(changes);
  };

  // HQ said that this tab may write now.
  const save = core._onSaveCallbackInner;
  core._onSaveCallbackInner = () => {
    if (core.forceSaveUndoRequest && hasUnsent()) {
      isInBetween = true;
      core.forceSaveUndoRequest = false;
      save.call(core);
      isInBetween = false;
      isFromBefore = false;
      // Sending them let go of everything that was ours.
      reserved = "no";
      // The editor asks HQ again as long as it wants to undo something.
      core.forceSaveUndoRequest = true;
    } else if (core.forceSaveUndoRequest && hasUnread()) {
      takeIn();
      whenRested(core._onSaveCallbackInner);
    } else save.call(core);
  };
  const whenRested = (next) =>
    setTimeout(() => (core.isLongAction() ? whenRested(next) : next()), 5);

  const isUndoing = () =>
    Boolean(core.forceSaveUndoRequest) || presses.isWaiting();
  const giveUp = () => {
    if (!isUndoing()) return;
    core.forceSaveUndoRequest = false;
    together.Set_GlobalLock(false);
    isRedo = false;
    reserved = "no";
    later = 0;
    presses.forget();
  };

  const reserve = async () => {
    reserved = "asked";
    const range = isRedo ? undone.at(-1)?.by : history.OwnRanges.at(-1 - later);
    const { Position = 0, Length = 0 } = range ?? {};
    const changes = history.Changes.slice(Position, Position + Length);
    const isOurs = await takeCells(changes);
    if (isOurs) reserved = "yes";
    else {
      giveUp();
      onTaken();
    }
  };

  // The editor's clock. It only goes on with an undo that holds the lock.
  const goOn = document.Continue_FastCollaborativeEditing;
  document.Continue_FastCollaborativeEditing = (...args) => {
    if (core.forceSaveUndoRequest) {
      if (!together.Get_GlobalLock()) together.Set_GlobalLock(true);
      if (reserved === "no") void reserve();
      if (reserved !== "yes") return;
    }
    return goOn.apply(document, args);
  };

  // The editor leaves the cursor where it was before the words came back, and whoever
  // types on would type in front of them.
  together.PostUndo = (state, changes) => {
    PostUndo.call(together, state, changes);
    reserved = "no";
    // With nothing to undo it says nothing, and nobody else could write any more.
    if (changes.length === 0) core.CoAuthoringApi.unLockDocument(true);
    const added = wasRedo && changes.findLast(isText);
    if (!added) return;
    const text = added.GetClass();
    text.SetCursorPosition(added.GetPos(added.GetItemsCount() - 1) + 1);
    text.Make_ThisElementCurrent();
    document.UpdateSelection?.();
  };

  /** The way the editor starts an undo: it first takes in what others did. */
  const start = () => {
    together.Set_GlobalLock(true);
    core.forceSaveUndoRequest = true;
  };
  const undo = document[names.undo];
  document[names.undo] = (...args) => {
    isFromBefore = isTogether() && hasUnsent();
    if (!isFromBefore) return undo.apply(document, args);
    if (!together.Get_GlobalLock()) start();
  };
  const redo = document[names.redo];
  document[names.redo] = (...args) => {
    if (!isTogether()) return redo.apply(document, args);
    if (!canRedo() || !core.canSave || together.Get_GlobalLock()) return;
    isFromBefore = false;
    isRedo = true;
    start();
  };

  // While the editor waits for an answer, it would do nothing.
  const presses = oneByOne({
    target: document,
    names: Object.values(names),
    isBusy: () =>
      isTogether() && Boolean(core.forceSaveUndoRequest || !core.canSave),
  });

  const show = core.sync_CanRedoCallback;
  core.sync_CanRedoCallback = (can) => {
    if (!isTogether()) return show.call(core, can);
    const event =
      document === core.wb ? "asc_onCanRedoChanged" : "asc_onCanRedo";
    core.sendEvent(event, canRedo());
  };
  return { isUndoing, giveUp };
}
