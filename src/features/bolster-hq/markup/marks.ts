import { around, type Box, type Point } from "./geometry";

/* What people draw on the canvas. Marks are kept in canvas coordinates, so they stay on
   what they point at however the canvas is moved or zoomed. */

interface Drawn {
  /** Canvas units in one screen pixel when it was drawn. A note written at 400% is as
      big on the mock-up as it looked, not four times as big. */
  scale: number;
}
export type Mark = Drawn &
  (
    | { kind: "pen"; points: Point[] }
    | { kind: "box"; box: Box }
    | { kind: "note"; at: Point; text: string }
  );
export type MarkTool = Mark["kind"];

export const LINE = 2.5;
export const NOTE = { font: 12, line: 16, padX: 8, padY: 4, radius: 5 };
const NOTE_LETTERS = 32;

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

/** A press that never became a line or a box is a slip, not a mark. */
export const isTooSmall = (mark: Mark) => {
  const { width, height } = boundsOf(mark);
  return mark.kind !== "note" && Math.max(width, height) < 5 * mark.scale;
};
