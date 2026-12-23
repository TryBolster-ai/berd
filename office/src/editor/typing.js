import { isLetter } from "./heldKeys.js";

/* Typing in a spreadsheet that others have open too.

   With the first letter in a cell the editor asks whose cell it is. The answer takes as
   long as the way to HQ's server and back. The editor did not wait for it: somebody who
   typed "5, Enter" quickly had their 5 in the cell before they were told that it belongs
   to somebody else, and from then on two people saw different numbers.

   Now typing in a cell cannot end before the answer is there. When it is no, the cell
   stays as it was and the person is told. It counts as no as well when somebody else
   changed this very cell while the question was on its way: the editor shows that only
   after typing ends, over what was typed, while everybody else sees what was typed.

   Whoever is told so is often in the middle of a word. The rest of it would begin again
   in the same cell and end up there, over what the other person wrote. So that goes too,
   until the person goes on to another cell or stops for a moment.

   So that waiting costs nobody a letter, keys that would end typing wait too, and so does
   a click on another cell, see heldKeys.js. */

const ENDS_TYPING = new Set([
  "Enter",
  "Tab",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);
/** The editor takes no answer for a no after ten seconds. HQ answers in the end, also
    when the server was away for a while, so there is no reason to give up. */
const NEVER_MS = 24 * 60 * 60_000;
/** Longer than anybody waits between two letters of a word. */
const NEW_WORD_MS = 1_000;

/** @param core the editor, see engine.js
    @param onTaken somebody else was first in the cell, so what was typed there is gone
    @returns what heldKeys.js has to know, and `stopAsking` for a file that nobody else
    gets to see any more */
export function askWhoseCell({ core, frame, onTaken }) {
  const locks = core.collaborativeEditing;
  core.CoAuthoringApi._CoAuthoringApi.errorTimeOut = NEVER_MS;

  // The editor knows a moment in which typing cannot end, but never says it has come.
  let asked = 0;
  const { lock, onStopEditCell } = locks;
  const { setCellEditMode } = core.wb;
  const { kLockTypeOther } = frame.AscCommon.c_oAscLockTypes;
  /** Somebody else's change to these cells is here, and not in the grid yet. */
  const isLate = (wanted) =>
    core.asc_getCellEditMode() &&
    wanted.some((one) => locks.getLockIntersection(one, kLockTypeOther, false));
  const holdTyping = () => {
    if (asked > 0 && core.asc_getCellEditMode()) locks.onStartEditCell();
  };
  locks.lock = function (wanted, onAnswer) {
    if (!onAnswer) return lock.call(this, wanted);
    asked++;
    return lock.call(this, wanted, (isOurs) => {
      asked--;
      onAnswer(isOurs && !isLate(wanted));
      holdTyping();
    });
  };
  core.wb.setCellEditMode = function (on) {
    setCellEditMode.call(this, on);
    if (on) holdTyping();
    else onStopEditCell.call(locks);
  };
  /** When the last letter came of a word that was refused. */
  let refused = Number.NEGATIVE_INFINITY;
  // Called for nothing but this: the answer was no.
  locks.onStopEditCell = function () {
    onStopEditCell.call(this);
    refused = Date.now();
    onTaken();
  };
  const goOn = () => {
    refused = Number.NEGATIVE_INFINITY;
  };
  const isRefused = (e) => {
    // Without a word to take letters from, these would empty the cell.
    const isPart = isLetter(e) || e.key === "Backspace" || e.key === "Delete";
    if (isPart && Date.now() - refused < NEW_WORD_MS) {
      refused = Date.now();
      return true;
    }
    goOn();
    return false;
  };
  frame.addEventListener("pointerdown", goOn, true);

  /** The list of functions that begin with the last letters. After quick typing it can
      stay open for letters that are no longer the last, and take the Enter. */
  const isListLate = () =>
    core.wb.lastFPos < 0 &&
    frame.document.querySelector("#menu-formula-selection.open") !== null;
  return {
    stopAsking() {
      asked = Number.NEGATIVE_INFINITY;
      onStopEditCell.call(locks);
    },
    isRefused,
    mustWait: (e) =>
      (ENDS_TYPING.has(e.key) || e.type === "pointerdown") &&
      (locks.getGlobalLockEditCell() || isListLate()),
    onWaiting() {
      if (isListLate()) core.sendEvent("asc_onFormulaCompleteMenu", null);
    },
  };
}
