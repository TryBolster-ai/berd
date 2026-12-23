/** How wide the longest line is, counted in letters of a font where all are the same
    width. Letters such as 漢 take two. A little too wide does no harm. */
export function widestLine(lines: string[], tabSize: number): number {
  let most = 0;
  for (const line of lines) {
    let width = line.length;
    // Most lines need no closer look.
    if (/[^\x20-\x7e]/.test(line)) {
      width = 0;
      for (const letter of line)
        width +=
          letter === "\t"
            ? tabSize - (width % tabSize)
            : letter > "\u2000"
              ? 2
              : 1;
    }
    if (width > most) most = width;
  }
  return most;
}
