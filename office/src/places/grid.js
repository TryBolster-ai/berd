/* Finds a cell again after others put in rows, sorted, or took columns out.

   A comment is about a price, and not about B7. Nothing in the file can follow the cell,
   for the reasons that words.js gives. So a place in a spreadsheet also has what the cell
   said, what the row is called and what the column is called, and the cell that has most
   of these is meant. One where the number changed is still found by its row and column. */

const ROW = 5;
const COLUMN = 1;
/** A sentence is that cell wherever it went. A number, or "Done", stands in many. */
const textWeight = (text) => {
  if (!text) return 0;
  return text.length >= 8 && /\p{L}/u.test(text) ? 6 : 2;
};

/** As much of what a cell says as is kept with a place. */
export const LONGEST_CELL = 200;

const said = (rows, r, c) =>
  String(rows[r]?.[c] ?? "")
    .trim()
    .slice(0, LONGEST_CELL);
const firstOf = (cells) => cells.findIndex((cell) => String(cell).trim());

/**
 * @param grid {top, left, rows}: what the used part of the sheet says, and where that
 *   begins, counted from 0
 * @param was {top, left} where the selection began
 * @param mark {down, along, text, row, column}: what tells the first cell of it that says
 *   something from all others, and how far from the beginning that one was
 * @returns {{top, left} | null} where it begins now
 */
export function findCells({ top, left, rows }, was, mark) {
  const weight = textWeight(mark.text);
  const known = weight + (mark.row ? ROW : 0) + (mark.column ? COLUMN : 0);
  if (!known) return was;
  const from = { r: was.top + mark.down, c: was.left + mark.along };
  let best = null;
  for (const [i, row] of rows.entries()) {
    const isRow = mark.row && said(rows, i, firstOf(row)) === mark.row;
    for (let j = 0; j < row.length; j++) {
      const isText = mark.text && said(rows, i, j) === mark.text;
      const same =
        (isText ? weight : 0) +
        (isRow ? ROW : 0) +
        (mark.column && said(rows, 0, j) === mark.column ? COLUMN : 0);
      const far = Math.abs(i + top - from.r) + Math.abs(j + left - from.c);
      if (!best || same > best.same || (same === best.same && far < best.far))
        best = { r: i + top, c: j + left, same, far };
    }
  }
  // The same number in the same column is not enough to say that this is the cell.
  if (!best || best.same < Math.min(known, ROW)) return null;
  return {
    top: Math.max(0, best.r - mark.down),
    left: Math.max(0, best.c - mark.along),
  };
}

const lettersOf = (column) => {
  let letters = "";
  for (let n = column + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
};
const columnOf = (letters) =>
  [...letters.toUpperCase()].reduce(
    (n, letter) => n * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;

const CELL = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/i;

/** @returns {{top, left, height, width} | null} null for whole rows and columns */
export function readRange(range) {
  const [, c1, r1, c2 = c1, r2 = r1] = CELL.exec(range) ?? [];
  if (!c1) return null;
  const [top, left] = [Number(r1) - 1, columnOf(c1)];
  return { top, left, height: r2 - top, width: columnOf(c2) - left + 1 };
}

export function writeRange({ top, left, height, width }) {
  const first = `${lettersOf(left)}${top + 1}`;
  if (height === 1 && width === 1) return first;
  return `${first}:${lettersOf(left + width - 1)}${top + height}`;
}
