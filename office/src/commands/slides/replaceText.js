import { childrenOf } from "./inside.js";
import { slideAt } from "./names.js";
import { eachTableCell } from "./numbers.js";
import { eachParagraph } from "./things.js";

/* Other words in the place of some, wherever they are on slides: in texts, tables,
   groups and notes. */

/** @param slides their numbers, or nothing for all of them
    @returns how many times it was there */
export function replaceOnSlides(find, replace, slides) {
  const wanted = slides?.map(slideAt) ?? Api.GetPresentation().GetAllSlides();
  let count = 0;
  const replaceIn = (paragraph) => {
    count += replaceInLine(paragraph, find, replace);
  };
  const look = (thing) => {
    const kind = thing.GetClassType();
    if (kind === "group") childrenOf(thing).forEach(look);
    else if (kind === "table")
      eachTableCell(thing, (cell) => {
        const content = cell.GetContent();
        for (let i = 0; i < content.GetElementsCount(); i++)
          replaceIn(content.GetElement(i));
      });
    else if (thing.GetDocContent?.()) eachParagraph(thing, replaceIn);
  };
  for (const slide of wanted) {
    slide.GetAllDrawings().forEach(look);
    const notes = slide.GetNotesPage()?.GetBodyShape();
    if (notes) eachParagraph(notes, replaceIn);
  }
  return count;
}

/** Slides cannot delete a place that a search found, as documents can. So this goes
    through the pieces that a line is made of: a piece starts where the look of the
    letters changes. The new words look like the first letter of the old ones. */
export function replaceInLine(paragraph, find, replace) {
  const BREAK = "\r";
  const pieces = [];
  for (let i = 0; i < paragraph.GetElementsCount(); i++)
    if (paragraph.GetElement(i).GetClassType?.() === "run")
      pieces.push(paragraph.GetElement(i));
  const letters = pieces.flatMap((piece) =>
    piece
      .GetText()
      .split("")
      .map((letter) => ({ letter, piece })),
  );
  const text = letters.map(({ letter }) => letter).join("");
  const changed = new Set();
  let count = 0;
  // From the end, so that the places before stay where they are.
  let at = text.lastIndexOf(find);
  while (at >= 0) {
    const { piece } = letters[at];
    const added = replace.split("").map((letter) => ({ letter, piece }));
    for (const old of letters.splice(at, find.length, ...added))
      changed.add(old.piece);
    count++;
    at = at < find.length ? -1 : text.lastIndexOf(find, at - find.length);
  }
  for (const piece of changed) {
    const words = letters
      .filter((l) => l.piece === piece)
      .map(({ letter }) => letter)
      .join("");
    piece.ClearContent();
    words.split(BREAK).forEach((line, i) => {
      if (i) piece.AddLineBreak();
      piece.AddText(line);
    });
    // Something else than letters was in there and is gone now.
    if (piece.GetText() !== words)
      throw new Error(`The words around "${find}" cannot be changed here`);
  }
  return count;
}
