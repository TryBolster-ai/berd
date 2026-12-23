/* The lines between cells, as light as in Google Sheets. The editor's own are nearly as
   dark as a border that somebody draws, so tables and headings did not stand out. The paper
   is white in the dark as well, so this is the same there. Borders that somebody draws keep
   their colour, and nothing of this gets into the file. */

const LINE = [226, 227, 227];

/** @param core the editor, see engine.js */
export function drawLightGrid(core) {
  const { defaultState: look } = core.wb.defaults.worksheetView.cells;
  look.border = new look.border.constructor(...LINE);
  core.wb.getWorksheet().draw();
}
