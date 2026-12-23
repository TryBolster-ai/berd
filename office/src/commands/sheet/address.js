/* The names of cells, for saying which ones a step will write to. This runs before the
   script does, so that the editor can keep others out of there for that moment. */

const CELL = /^\$?([A-Z]{1,3})\$?(\d+)$/i;

const numberOf = (letters) =>
  [...letters.toUpperCase()].reduce(
    (sum, letter) => sum * 26 + letter.charCodeAt(0) - 64,
    0,
  );
/** The name of a column, 28 is AB. Scripts use it too. */
export function lettersOf(number) {
  if (number <= 0) return "";
  const left = Math.floor((number - 1) / 26);
  return lettersOf(left) + String.fromCharCode(65 + ((number - 1) % 26));
}

/** The cells that rows of values fill, from the first one on. */
export function boxFrom(at, rows) {
  const [, letters, row] = CELL.exec(at) ?? [];
  if (!letters) throw new Error(`"${at}" is not a cell like B2`);
  const wide = Math.max(1, ...rows.map((values) => values?.length ?? 0));
  const last = lettersOf(numberOf(letters) + wide - 1);
  return `${at}:${last}${Number(row) + Math.max(rows.length, 1) - 1}`;
}

export const cellsOf = (sheet, ranges) =>
  ranges.map((range) => ({ sheet, range }));

/** For what is not only about cells, such as rows that move, charts and filters. Nobody
    else changes anything on the sheet in that moment. */
export const wholeSheet = ({ sheet }) => [{ sheet, whole: true }];
