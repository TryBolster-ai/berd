import assert from "node:assert/strict";
import { test } from "node:test";
import { mendUndo } from "../src/editor/undo.js";
import { keepUndoFromCells } from "../src/editor/undoAndCells.js";

/* A spreadsheet as far as undo knows it. Its clock stands still while a cell is open, as
   the real one does, and `answer` is what HQ says to an undo that asked. */

const nothing = () => {};

function sheet(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const did = [];
  const history = {
    Changes: [],
    OwnRanges: [],
    UndoOwnPoint: () => [],
    GetReverseOwnChanges: () => [],
    AddOwnChanges: nothing,
    CommuteContentChange: () => true,
  };
  const together = {
    CoHistory: history,
    PostUndo: nothing,
    Is_Fast: () => true,
    Is_SingleUser: () => false,
    // Of a spreadsheet, where it does nothing.
    Get_GlobalLock: () => false,
    Set_GlobalLock: nothing,
  };
  let isOpen = false;
  const ofCell = (name) => () => did.push(`${name} in the cell`);
  const start = () => {
    core.forceSaveUndoRequest = true;
  };
  const wb = {
    input: { isFocused: false },
    cellEditor: { undo: ofCell("undo"), redo: ofCell("redo") },
    undo: start,
    redo: start,
    _onEditCell() {
      isOpen = true;
    },
    _blurCellEditor: () => did.push("back to the grid"),
    Continue_FastCollaborativeEditing: nothing,
  };
  const core = {
    wb,
    canSave: true,
    forceSaveUndoRequest: false,
    asc_getCellEditMode: () => isOpen,
    isLongAction: () => false,
    sendEvent: nothing,
    sync_CanRedoCallback: nothing,
    _onSaveCallbackInner() {
      did.push("undo in the file");
      core.forceSaveUndoRequest = false;
    },
  };
  const undoing = mendUndo({
    core,
    document: wb,
    names: { undo: "undo", redo: "redo" },
    together,
    hasUnsent: () => false,
    hasUnread: () => false,
    takeIn: nothing,
    isKept: () => false,
    isNote: () => false,
    takeCells: async () => true,
    onTaken: nothing,
  });
  keepUndoFromCells({ core, isUndoing: undoing.isUndoing });
  return {
    wb,
    did,
    undoing,
    isOpen: () => isOpen,
    isStuck: () => isOpen && core.forceSaveUndoRequest,
    answer() {
      if (!isOpen && core.forceSaveUndoRequest) core._onSaveCallbackInner();
      t.mock.timers.tick(20);
    },
  };
}

test("while a cell is open, undo and redo are about what is typed in it", (t) => {
  const { wb, did, isStuck } = sheet(t);
  wb._onEditCell();
  wb.undo();
  wb.redo();
  assert.deepEqual(did, ["undo in the cell", "redo in the cell"]);
  assert.equal(isStuck(), false);
});

test("no cell opens before every undo that was pressed is done", (t) => {
  const { wb, did, undoing, answer, isOpen } = sheet(t);
  wb.undo();
  wb.undo();
  wb._onEditCell();
  assert.equal(isOpen(), false);
  answer();
  // The second one has its turn now.
  assert.equal(undoing.isUndoing(), true);
  wb._onEditCell();
  assert.equal(isOpen(), false);
  answer();
  assert.deepEqual(did, ["undo in the file", "undo in the file"]);
  assert.equal(undoing.isUndoing(), false);
  wb._onEditCell();
  assert.equal(isOpen(), true);
});

test("a click in the line above the grid gives the keyboard back while no cell opens", (t) => {
  const { wb, did, isOpen } = sheet(t);
  wb.undo();
  wb.input.isFocused = true;
  wb._onEditCell();
  assert.deepEqual(did, ["back to the grid"]);
  assert.equal(wb.input.isFocused, false);
  assert.equal(isOpen(), false);
});

test("an undo can be given up, with those that wait", (t) => {
  const { wb, did, undoing, answer, isOpen } = sheet(t);
  wb.undo();
  wb.undo();
  undoing.giveUp();
  wb._onEditCell();
  assert.equal(isOpen(), true);
  answer();
  assert.deepEqual(did, []);
});
