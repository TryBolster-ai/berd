/* Which cells are selected. They are named by their line and column and not by number,
   so that rows others add or move never move someone's selection to another cell. */

export interface Spot {
  line: string;
  column: string;
}
export interface Range {
  /** Where it started. This is the cell that is typed in. */
  from: Spot;
  to: Spot;
}
/** Lines and columns on screen, in their order. */
export interface Sheet {
  lines: string[];
  columns: string[];
}
export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const one = (spot: Spot): Range => ({ from: spot, to: spot });

/** Null when part of it is gone. */
export function boxOf(
  range: Range | null,
  { lines, columns }: Sheet,
): Box | null {
  if (!range) return null;
  const ys = [range.from.line, range.to.line].map((l) => lines.indexOf(l));
  const xs = [range.from.column, range.to.column].map((c) =>
    columns.indexOf(c),
  );
  if (Math.min(...ys, ...xs) < 0) return null;
  return {
    top: Math.min(...ys),
    bottom: Math.max(...ys),
    left: Math.min(...xs),
    right: Math.max(...xs),
  };
}

export const isOne = (box: Box) =>
  box.top === box.bottom && box.left === box.right;

const within = (n: number, count: number) =>
  Math.max(0, Math.min(count - 1, n));

/** One step, or as far as it goes with a large one. */
export function step(
  range: Range,
  by: { x?: number; y?: number },
  sheet: Sheet,
  extend = false,
): Range {
  const { lines, columns } = sheet;
  // The end that moves is the one that went last.
  const at = extend ? range.to : range.from;
  const spot = {
    line: lines[within(lines.indexOf(at.line) + (by.y ?? 0), lines.length)],
    column:
      columns[within(columns.indexOf(at.column) + (by.x ?? 0), columns.length)],
  };
  return extend ? { from: range.from, to: spot } : one(spot);
}

/** The next cell to fill in: past the last column comes the next row. */
export function next(range: Range, back: boolean, sheet: Sheet): Range {
  const { lines, columns } = sheet;
  const y = lines.indexOf(range.from.line);
  const at = y * columns.length + columns.indexOf(range.from.column);
  const to = within(at + (back ? -1 : 1), lines.length * columns.length);
  return one({
    line: lines[Math.floor(to / columns.length)],
    column: columns[to % columns.length],
  });
}

export const everything = ({ lines, columns }: Sheet): Range | null =>
  lines.length && columns.length
    ? {
        from: { line: lines[0], column: columns[0] },
        to: {
          line: lines[lines.length - 1],
          column: columns[columns.length - 1],
        },
      }
    : null;
