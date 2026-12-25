import { around, type Box, type Point } from "./geometry";

/* What people draw to show what they mean: on the canvas of mock-ups, for the product
   manager, and on a picture of what stands beside a coding conversation, for its agent.
   Marks are kept in the coordinates of what they were drawn on, so they stay on what they
   point at however it is moved, zoomed or made wider. */

interface Drawn {
  /** Canvas units in one screen pixel when it was drawn. A note written at 400% is as
      big on the mock-up as it looked, not four times as big. */
  scale: number;
  /** The comment on a box or a line. The canvas has none: a note beside it says it there. */
  says?: string;
}
export type Mark = Drawn &
  (
    | { kind: "pen"; points: Point[] }
    | { kind: "box"; box: Box }
    | { kind: "note"; at: Point; text: string }
  );
export type MarkTool = Mark["kind"];

/** What the person says about it. Of a note, or a point, that is its text. */
export const saysOf = (mark: Mark) =>
  mark.kind === "note" ? mark.text : (mark.says ?? "");
export const withWords = (mark: Mark, words: string): Mark =>
  mark.kind === "note" ? { ...mark, text: words } : { ...mark, says: words };

export const LINE = 2.5;
export const NOTE = { font: 12, line: 16, padX: 8, padY: 4, radius: 5 };
const NOTE_LETTERS = 32;
/** A number instead of the words, for marks whose comments stand in a list. */
export const NUMBER = { radius: 10, font: 11, ring: 2 };

/** Text broken into lines of at most so many letters. A longer word stays whole. */
export function linesOf(text: string, letters: number): string[] {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const last = lines[lines.length - 1];
    const longer = last ? `${last} ${word}` : word;
    if (longer.length <= letters || !last) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}
/** The page and the picture both break a note here, so that both look the same. */
export const noteLines = (text: string) => linesOf(text, NOTE_LETTERS);

export function boundsOf(mark: Mark): Box {
  if (mark.kind === "box") return mark.box;
  if (mark.kind === "pen") return around(mark.points);
  const lines = noteLines(mark.text);
  const letters = Math.max(...lines.map((l) => l.length));
  return {
    ...mark.at,
    width: (letters * NOTE.font * 0.55 + NOTE.padX * 2) * mark.scale,
    height: (lines.length * NOTE.line + NOTE.padY * 2) * mark.scale,
  };
}

/** Where the number of a mark stands: on the corner of a box, where a line begins, or on
    the point itself. The top and left edge never cut it off, because a box around a whole
    page begins there. */
export function numberAt(mark: Mark): Point {
  const at =
    mark.kind === "box"
      ? mark.box
      : mark.kind === "pen"
        ? mark.points[0]
        : mark.at;
  const least = NUMBER.radius * mark.scale;
  return { x: Math.max(least, at.x), y: Math.max(least, at.y) };
}

/** A press that never became a line or a box is a slip, not a mark. */
export const isTooSmall = (mark: Mark) => {
  const { width, height } = boundsOf(mark);
  return mark.kind !== "note" && Math.max(width, height) < 5 * mark.scale;
};
