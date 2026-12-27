/* Where files are on the screen. Worked out and not measured, because most files of
   a long list are not on the page. */

export interface Layout {
  columns: number;
  rowHeight: number;
  tileWidth: number;
}

export const GAP = 12;
const TILE_MIN = 168;
/** Under the preview: the name and a line about it. */
const TILE_TEXT = 58;

/** A line of the list with its icon in a tile, as in Bolster's lists. It was 44, which
    is now the compact line. */
export const LIST_ROW = 56;
export const COMPACT_ROW = 44;
/** In search results, with a line of text under the name. */
export const RESULT_ROW = 60;

export const listLayout = (width: number, rowHeight: number): Layout => ({
  columns: 1,
  rowHeight,
  tileWidth: width,
});

/** As many as fit, and at least two so that a phone does not show one at a time. */
export function gridLayout(width: number): Layout {
  const columns = Math.max(2, Math.floor((width + GAP) / (TILE_MIN + GAP)));
  const tileWidth = (width - GAP * (columns - 1)) / columns;
  return {
    columns,
    tileWidth,
    rowHeight: Math.round(tileWidth * 0.66) + TILE_TEXT + GAP,
  };
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const boxOf = (
  a: { x: number; y: number },
  b: { x: number; y: number },
): Box => ({
  left: Math.min(a.x, b.x),
  top: Math.min(a.y, b.y),
  right: Math.max(a.x, b.x),
  bottom: Math.max(a.y, b.y),
});

/** Which files a box touches, by their number in the list. */
export function hitsIn(
  box: Box,
  { columns, rowHeight, tileWidth }: Layout,
  count: number,
): number[] {
  const gap = columns === 1 ? 0 : GAP;
  const hits: number[] = [];
  const first = Math.max(0, Math.floor(box.top / rowHeight));
  const last = Math.floor(box.bottom / rowHeight);
  for (let row = first; row <= last; row += 1) {
    if (box.top > (row + 1) * rowHeight - gap) continue;
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      if (index >= count) return hits;
      const left = column * (tileWidth + GAP);
      if (box.left <= left + tileWidth && box.right >= left) hits.push(index);
    }
  }
  return hits;
}
