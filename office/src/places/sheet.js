import { findCells, LONGEST_CELL, readRange, writeRange } from "./grid.js";
import { nameOf } from "./names.js";

/* Places in a spreadsheet, see watch.js and grid.js. The functions in SCRIPTS run inside
   the editor, like those in commands/, and can use nothing else from here. */

/** More of a sheet than this is not looked through. */
const LOOKED_THROUGH = "A1:CV20000";
/** What a row is called stands in one of its first columns. */
const LONGEST_WAY_TO_A_NAME = 100;

const SCRIPTS = {
  /** The chart or picture that was clicked, or null. */
  drawing: () => {
    const sheet = Api.GetActiveSheet();
    const [drawing] = sheet.GetSelectedDrawings();
    if (!drawing) return null;
    const type = drawing.GetClassType();
    const name = drawing.GetName();
    return { sheet: sheet.GetName(), type, name };
  },
  drawings: () =>
    Api.GetSheets().flatMap((sheet) =>
      sheet.GetAllDrawings().map((drawing, nth) => ({
        sheet: sheet.GetName(),
        type: drawing.GetClassType(),
        name: drawing.GetName(),
        nth,
      })),
    ),
  selectDrawing: ({ sheet, nth }) => {
    Api.GetSheet(sheet).GetAllDrawings()[nth].Select();
  },
  selected: ({ longest, names, longestCell }) => {
    const range = Api.GetSelection();
    const sheet = Api.GetActiveSheet().GetName();
    const address = range
      .GetAddress(false, false, "xlA1", false)
      .replace(/^.*!/, "");
    const all = Api.GetActiveSheet().GetUsedRange();
    // A whole column has a million cells, and nearly all of them are empty. It throws
    // when the two have no cell in common.
    let used = null;
    try {
      used = Api.Intersect(range, all);
    } catch {}
    let text = "";
    let row = null;
    let first = null;
    used?.ForEach((cell) => {
      if (text.length > longest) return;
      const value = cell.GetText() ?? "";
      const at = cell.GetRow();
      if (!first && value.trim())
        first = { row: at, column: cell.GetCol(), text: value };
      text += row === null ? value : (at === row ? "\t" : "\n") + value;
      row = at;
    });
    const at = first ?? {
      row: range.GetRow(),
      column: range.GetCol(),
      text: "",
    };
    const said = (r, c) => short(Api.GetActiveSheet().GetCells(r, c).GetText());
    const short = (value) =>
      String(value ?? "")
        .trim()
        .slice(0, longestCell);
    let name = "";
    const left = all.GetCol();
    for (let c = left; !name && c < at.column && c < left + names; c++)
      name = said(at.row, c);
    return {
      sheet,
      address,
      text,
      // The cell itself is not its own name.
      mark: {
        down: at.row - range.GetRow(),
        along: at.column - range.GetCol(),
        text: short(at.text),
        row: name,
        column: at.row > all.GetRow() ? said(all.GetRow(), at.column) : "",
      },
    };
  },
  names: () => Api.GetSheets().map((sheet) => sheet.GetName()),
  grid: ({ sheet, within }) => {
    const ws = Api.GetSheet(sheet);
    const used = ws.GetUsedRange();
    let part = used;
    try {
      part = Api.Intersect(ws.GetRange(within), used);
    } catch {}
    const rows = part.GetText();
    return {
      top: part.GetRow() - 1,
      left: part.GetCol() - 1,
      // One cell comes by itself.
      rows: Array.isArray(rows) ? rows : [[rows ?? ""]],
    };
  },
};

const gridOf = (engine, sheet) =>
  engine.read(SCRIPTS.grid, { sheet, within: LOOKED_THROUGH });

export function selected(engine, { longest }) {
  const drawing = engine.read(SCRIPTS.drawing);
  if (drawing) {
    const name = `${drawing.sheet}: ${nameOf(drawing.type)}`;
    return { text: name, about: name, place: { drawing } };
  }
  const { sheet, address, text, mark } = engine.read(SCRIPTS.selected, {
    longest,
    names: LONGEST_WAY_TO_A_NAME,
    longestCell: LONGEST_CELL,
  });
  const name = `${sheet}!${address}`;
  return {
    text: text.trim() ? `${name}\n${text}` : "",
    about: text.trim() ? `${name}: ${text.trim()}` : name,
    // Whole rows and columns are too much to find again.
    place: { sheet, range: address, ...(readRange(address) && { mark }) },
  };
}

/** The one with this name, on another sheet only when it is not on its own any more. */
function goToDrawing(engine, { sheet, type, name }) {
  const same = engine
    .read(SCRIPTS.drawings)
    .filter((one) => one.type === type && one.name === name);
  const found = same.find((one) => one.sheet === sheet) ?? same[0];
  if (!found || !engine.showDrawing(found)) return false;
  engine.read(SCRIPTS.selectDrawing, found);
  return true;
}

/** @param place `sheet` is left out for the one that is open
    @returns whether the cells are still there, or were moved */
export function goTo(engine, { drawing, sheet, range, mark }) {
  if (drawing) return goToDrawing(engine, drawing);
  const was = readRange(range);
  if (!mark || !was) return engine.selectCells({ sheet, range });
  const names = engine.read(SCRIPTS.names);
  // Another sheet only when this one is gone. It may have been given another name.
  for (const name of names.includes(sheet) ? [sheet] : names) {
    const now = findCells(gridOf(engine, name), was, mark);
    if (now)
      return engine.selectCells({
        sheet: name,
        range: writeRange({ ...was, ...now }),
      });
  }
  return false;
}
