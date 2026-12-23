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

   It also mends four mistakes in the editor's undo. The first two made people see
   different things in the same file from then on.

   When two people delete the same letters at the same moment, only one of them really
   does. The other one's undo brought the letters back, but only on their own screen. Now
   it brings back nothing, as somebody else deleted them too.

   Undo has to ask HQ first, which takes a moment. Letters typed in that moment were not
   counted when working out where the undone change is by now. Now they are sent first,
   and then undo takes back what it was pressed for, not those letters.

   Before it undoes something, the editor takes in what others did. When that needed a
   moment, for example for a font, it undid nothing and never sent anything again. Now it
   waits.

   Between pressing undo and doing it, the editor holds a lock. In sheets, an answer about
   a cell that arrives in that moment gives the lock back, and the undo was never done.
   Now it is taken again. */

const isText = (change) =>
  change.IsContentChange?.() &&
  change.IsAdd() &&
  change.GetClass()?.SetCursorPosition;

/** Somebody else had deleted those letters already. */
const didNothing = (change) =>
  change.IsContentChange?.() &&
  (change.UseArray ? change.PosArray[0] : change.Pos) === false;

/** @param core the editor, see engine.js
    @param document what the undo and redo keys work on
    @param redoName its function for redo
    @param together what the editor keeps about other people's changes
    @param hasUnsent whether something here was not handed over yet
    @param hasUnread whether something of others is not in the file here yet
    @param takeIn puts that in
    @param isKept whether a change is one that nobody ever wants to take back */
export function mendUndo({
  core,
  document,
  redoName,
  together,
  hasUnsent,
  hasUnread,
  takeIn,
  isKept,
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
  let isInBetween = false;

  const isTogether = () => together.Is_Fast() && !together.Is_SingleUser();
  const canRedo = () => isTogether() && undone.length > 0;

  const mark = ({ Position, Length }, isNothing) => {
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

  history.GetReverseOwnChanges = () =>
    GetReverseOwnChanges.call(history).filter((change) => !isKept(change));

  history.UndoOwnPoint = () => {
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
  history.AddOwnChanges = (changes, ...rest) => {
    if (changes.length > 0) {
      undone = [];
      if (isInBetween) later++;
    }
    return AddOwnChanges.call(history, changes, ...rest);
  };

  // HQ said that this tab may write now.
  const save = core._onSaveCallbackInner;
  core._onSaveCallbackInner = () => {
    if (core.forceSaveUndoRequest && hasUnsent()) {
      isInBetween = true;
      core.forceSaveUndoRequest = false;
      save.call(core);
      isInBetween = false;
      // The editor asks HQ again as long as it wants to undo something.
      core.forceSaveUndoRequest = true;
    } else if (core.forceSaveUndoRequest && hasUnread()) {
      takeIn();
      whenRested(core._onSaveCallbackInner);
    } else save.call(core);
  };
  const whenRested = (next) =>
    setTimeout(() => (core.isLongAction() ? whenRested(next) : next()), 5);

  // The editor's clock. It only goes on with an undo that holds the lock.
  const goOn = document.Continue_FastCollaborativeEditing;
  document.Continue_FastCollaborativeEditing = (...args) => {
    if (core.forceSaveUndoRequest && !together.Get_GlobalLock())
      together.Set_GlobalLock(true);
    return goOn.apply(document, args);
  };

  // The editor leaves the cursor where it was before the words came back, and whoever
  // types on would type in front of them.
  together.PostUndo = (state, changes) => {
    PostUndo.call(together, state, changes);
    // With nothing to undo it says nothing, and nobody else could write any more.
    if (changes.length === 0) core.CoAuthoringApi.unLockDocument(true);
    const added = wasRedo && changes.findLast(isText);
    if (!added) return;
    const text = added.GetClass();
    text.SetCursorPosition(added.GetPos(added.GetItemsCount() - 1) + 1);
    text.Make_ThisElementCurrent();
    document.UpdateSelection?.();
  };

  const alone = document[redoName];
  document[redoName] = (...args) => {
    if (!isTogether()) return alone.apply(document, args);
    if (!canRedo() || !core.canSave || together.Get_GlobalLock()) return;
    // The way the editor starts an undo: it first takes in what others did.
    isRedo = true;
    together.Set_GlobalLock(true);
    core.forceSaveUndoRequest = true;
  };

  const show = core.sync_CanRedoCallback;
  core.sync_CanRedoCallback = (can) => {
    if (!isTogether()) return show.call(core, can);
    const event =
      document === core.wb ? "asc_onCanRedoChanged" : "asc_onCanRedo";
    core.sendEvent(event, canRedo());
  };
}
