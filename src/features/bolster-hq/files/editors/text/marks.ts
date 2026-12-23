import type { Piece } from "./highlighting";

/** A stretch of the text that is lit up. */
export interface Mark {
  from: number;
  to: number;
  /** One of the words found, the one they are at, or where a link or comment led. */
  kind: "found" | "here" | "lit";
}

export interface MarkedPiece extends Piece {
  mark?: Mark["kind"];
}

/** The marks in a stretch of text, counted from its start. */
export const marksIn = (marks: Mark[], from: number, to: number): Mark[] =>
  marks
    .filter((m) => m.from < to && m.to > from)
    .map((m) => ({ ...m, from: m.from - from, to: m.to - from }));

/** Cuts the coloured pieces of a line where a mark starts or ends. */
export function cutAtMarks(pieces: Piece[], marks: Mark[]): MarkedPiece[] {
  if (marks.length === 0) return pieces;
  const stops = marks.flatMap((m) => [m.from, m.to]).sort((a, b) => a - b);
  const cut: MarkedPiece[] = [];
  let start = 0;
  for (const { text, color } of pieces) {
    const end = start + text.length;
    let from = start;
    for (const to of [...stops.filter((s) => s > start && s < end), end]) {
      if (to === from) continue;
      const mark = marks.find((m) => m.from <= from && m.to >= to)?.kind;
      cut.push({ text: text.slice(from - start, to - start), color, mark });
      from = to;
    }
    start = end;
  }
  return cut;
}
