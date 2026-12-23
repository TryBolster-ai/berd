import type { OfficeKind, Place } from "./conversation";

/* A link to a place in an office file has the place in words behind "at=":
   `Budget!B4:C9` or `B4` in a spreadsheet, `slide=3` in slides, and a few words that
   are there in a document. */

const CELLS = /^(?:(.+)!)?([A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?)$/i;
const SLIDE = /^slide=(\d+)$/;

/** The place for the editor, or null when the link means nothing in this kind. */
export function placeIn(kind: OfficeKind, spot: string): Place | null {
  if (kind === "document") return { quote: spot, at: 0 };
  if (kind === "slides") {
    const number = Number(SLIDE.exec(spot)?.[1]);
    return number ? { slide: number - 1, quote: "" } : null;
  }
  const cells = CELLS.exec(spot);
  return cells && { sheet: cells[1] ?? null, range: cells[2].toUpperCase() };
}
