/* What the keys do in a text file beyond typing letters. Each gives the piece of the
   text that changes, so that the browser's own undo can take it back. */

export interface Edit {
  /** What goes. */
  from: number;
  to: number;
  /** What comes in its place. */
  insert: string;
  /** What is selected afterwards. */
  select: [number, number];
}

/** What one step in is in this file: a tab or some spaces, as most lines have it. */
export function indentOf(text: string, ext: string): string {
  const starts = text.slice(0, 100_000).match(/^(\t+| {2,})(?=\S)/gm) ?? [];
  const tabs = starts.filter((s) => s.startsWith("\t")).length;
  if (tabs > starts.length / 2) return "\t";
  if (starts.length === 0) return ext === "go" ? "\t" : "  ";
  const widths = starts.filter((s) => !s.startsWith("\t")).map((s) => s.length);
  return " ".repeat(widths.every((w) => w % 4 === 0) ? 4 : 2);
}

const lineStart = (text: string, at: number) =>
  text.lastIndexOf("\n", at - 1) + 1;

/** The start of the first selected line and the end of the last. A line of which
    only the start is selected does not count. */
function wholeLines(text: string, start: number, end: number) {
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const stop = text.indexOf("\n", last);
  return { from: lineStart(text, start), to: stop < 0 ? text.length : stop };
}

function eachLine(
  text: string,
  [start, end]: [number, number],
  change: (line: string) => string,
): Edit {
  const { from, to } = wholeLines(text, start, end);
  const before = text.slice(from, to).split("\n");
  const after = before.map(change);
  const insert = after.join("\n");
  const first = after[0].length - before[0].length;
  const grown = insert.length - (to - from);
  return {
    from,
    to,
    insert,
    select: [Math.max(from, start + first), Math.max(from, end + grown)],
  };
}

/** Moves the selected lines one step in. Empty ones stay empty. */
export const moveIn = (
  text: string,
  selection: [number, number],
  unit: string,
): Edit => eachLine(text, selection, (line) => (line ? unit + line : line));

/** The Tab key: moves lines in when several are selected, and otherwise goes on to
    the next stop from where the caret is. */
export function tab(
  text: string,
  [start, end]: [number, number],
  unit: string,
): Edit {
  if (text.slice(start, end).includes("\n"))
    return moveIn(text, [start, end], unit);
  const column = start - lineStart(text, start);
  const insert =
    unit === "\t" ? unit : " ".repeat(unit.length - (column % unit.length));
  const at = start + insert.length;
  return { from: start, to: end, insert, select: [at, at] };
}

export const moveOut = (
  text: string,
  selection: [number, number],
  unit: string,
): Edit =>
  eachLine(text, selection, (line) =>
    line.startsWith("\t")
      ? line.slice(1)
      : line.replace(
          new RegExp(`^ {1,${unit === "\t" ? 4 : unit.length}}`),
          "",
        ),
  );

/** Enter goes on below at the same depth, and one deeper after something opened. */
export function newLine(
  text: string,
  [start, end]: [number, number],
  unit: string,
): Edit {
  const line = text.slice(lineStart(text, start), start);
  const depth = /^[ \t]*/.exec(line)?.[0] ?? "";
  const opens = /[{[(:]\s*$/.test(line);
  const closes = opens && /^[ \t]*[}\])]/.test(text.slice(end));
  const insert = `\n${depth}${opens && depth !== line ? unit : ""}`;
  const at = start + insert.length;
  return {
    from: start,
    to: end,
    insert: closes ? `${insert}\n${depth}` : insert,
    select: [at, at],
  };
}

/** Where a place in the old text is in the new one, so that a caret stays with the
    words around it when someone else's save comes in. */
export function placeIn(before: string, after: string, at: number): number {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start += 1;
  if (at <= start) return at;
  let end = 0;
  while (
    end < shortest - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end += 1;
  const fromEnd = before.length - at;
  return fromEnd <= end ? after.length - fromEnd : after.length - end;
}

/** Counted from 1, as people do. */
export function lineAndColumn(text: string, at: number) {
  let line = 1;
  let from = 0;
  for (;;) {
    const next = text.indexOf("\n", from);
    if (next < 0 || next >= at) break;
    line += 1;
    from = next + 1;
  }
  return { line, column: at - from + 1 };
}

/** Where a line starts. The end of the text when there are fewer lines. */
export function startOfLine(text: string, line: number): number {
  let from = 0;
  for (let i = 1; i < line; i += 1) {
    const next = text.indexOf("\n", from);
    if (next < 0) return text.length;
    from = next + 1;
  }
  return from;
}
