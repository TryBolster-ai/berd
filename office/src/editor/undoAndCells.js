/* Undo in a spreadsheet, and a cell that somebody types in, while others have the file open
   as well. They have to keep out of each other's way.

   Undo asks HQ first, and it is the editor's clock that then goes on with it. That clock
   stands still while a cell is open. The keys that would close the cell wait for undo in
   turn, see heldKeys.js. So with both at once the editor stood still for good: whatever
   the person did from then on reached nobody, and nothing said so. One click on the
   undo button in the middle of typing was enough, or pressing undo twice and typing on.

   In a document the editor holds a lock from pressing undo to doing it. In a
   spreadsheet it has the same lock, and it does nothing.

   So while a cell is open, undo and redo are about what was typed in it, as the keys for
   them always were in there, and never about the file. And while an undo is on its way no
   cell opens. What is typed waits for it. A click does nothing, as in any other moment in
   which the editor is busy: a person sees that and clicks again. */

/** After undo.js, which knows nothing of cells that are open.
    @param core the editor, see engine.js
    @param isUndoing see undo.js */
export function keepUndoFromCells({ core, isUndoing }) {
  const grid = core.wb;
  for (const name of ["undo", "redo"]) {
    const ofFile = grid[name];
    grid[name] = (...args) =>
      core.asc_getCellEditMode()
        ? grid.cellEditor[name]()
        : ofFile.apply(grid, args);
  }
  // By a click, the line above the grid, a button for a formula, or a word in Japanese or
  // Chinese, which never waits.
  const openCell = grid._onEditCell;
  grid._onEditCell = (...args) => {
    if (!isUndoing()) return openCell.apply(grid, args);
    if (!grid.input.isFocused) return;
    // The line has the keyboard already, and words typed there would belong to no cell.
    // The editor gives it back to the grid in the same way when it closes one.
    grid._blurCellEditor();
    grid.input.isFocused = false;
  };
}
