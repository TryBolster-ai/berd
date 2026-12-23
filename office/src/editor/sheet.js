import { dropMarks } from "./noMarks.js";
import { drawLightGrid } from "./sheetColors.js";
import { addSheetKeys } from "./sheetKeys.js";
import { createPastingOfValues } from "./sheetPasting.js";

/** What a spreadsheet has on top of the other kinds, once it is open.
    @param frame the window that the editor runs in */
export function setUpSheet({ core, frame, canEdit }) {
  dropMarks({ core, frame });
  drawLightGrid(core);
  if (!canEdit) return;
  const pasteValues = createPastingOfValues({ core, frame });
  addSheetKeys({ core, frame, pasteValues });
}
