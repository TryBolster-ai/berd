/* The keys of Google Sheets and Excel that the editor has a button for and no key.

   Cmd+D and Cmd+R fill the first row or column of what is selected into the rest. With a
   single cell, what is above or on the left of it.

   Cmd+Shift+L stays the filter, as in Excel, and does not go to the left as in Google
   Sheets: text is there already. */

import { openReplace } from "./replacing.js";

/** Where the grid listens. In a cell that somebody types in, and in the fields of dialogs,
    these keys do nothing. */
const OF_GRID = "area_id";

/** @param pasteValues see sheetPasting.js */
export function addSheetKeys({ core, frame, pasteValues }) {
  const { Asc: names, AscCommon: common } = frame;
  const { c_oAscSelectionType: selected, c_oAscFillType: fills } = names;
  const { c_oAscInsertOptions: into, c_oAscDeleteOptions: out } = names;

  const align = (to) => () => core.asc_setCellAlign(to);
  const strike = () => {
    const look = core.asc_getCellInfo().asc_getXfs();
    core.asc_setCellStrikeout(!look.asc_getFontStrikeout());
  };
  const sum = () =>
    core.asc_insertInCell("SUM", names.c_oAscPopUpSelectorType.Func, true);

  /** By the letter, which is elsewhere on some keyboards. */
  const WITH_CMD = {
    d: () => core.asc_FillCells(fills.fillDown),
    r: () => core.asc_FillCells(fills.fillRight),
  };
  const WITH_CMD_SHIFT = {
    e: align(common.align_Center),
    h: () => openReplace(frame),
    r: align(common.align_Right),
    v: pasteValues,
    x: strike,
  };
  /** By the place on the keyboard: Shift and Alt make other signs of these. */
  const SHOW = {
    Digit9: () => core.asc_showRows(),
    Digit0: () => core.asc_showColumns(),
  };
  const HIDE = {
    Digit9: () => core.asc_hideRows(),
    Digit0: () => core.asc_hideColumns(),
  };

  /** Puts in or takes out as many whole rows or columns as are selected. With other cells
      selected the editor has a use of its own for one of these keys, the sum. */
  const lines = (code) => {
    const what = core.asc_getCellInfo().asc_getSelectionType();
    const isRows = what === selected.RangeRow;
    if (!isRows && what !== selected.RangeCol) return null;
    return {
      Equal: () =>
        core.asc_insertCells(isRows ? into.InsertRows : into.InsertColumns),
      Minus: () =>
        core.asc_deleteCells(isRows ? out.DeleteRows : out.DeleteColumns),
    }[code];
  };

  const workOf = (e) => {
    const { code, shiftKey: isShift, altKey: isAlt } = e;
    const letter = e.key.toLowerCase();
    // As in Excel. On a Mac the browser keeps Excel's own key, Cmd+Shift+T, for itself.
    if (!(e.metaKey || e.ctrlKey))
      return isAlt && !isShift && code === "Equal" ? sum : null;
    if (isAlt) return isShift ? null : (HIDE[code] ?? lines(code));
    return isShift ? (WITH_CMD_SHIFT[letter] ?? SHOW[code]) : WITH_CMD[letter];
  };

  frame.addEventListener(
    "keydown",
    (e) => {
      if (e.target.id !== OF_GRID || core.asc_getCellEditMode()) return;
      const work = workOf(e);
      if (!work) return;
      // The browser would keep a bookmark, or load the page again. It has to paste, though:
      // nobody else can read what is on the clipboard without asking.
      if (work !== pasteValues) e.preventDefault();
      e.stopImmediatePropagation();
      work();
    },
    true,
  );
}
