import { changesBetween, mergeLetters } from "./changes.js";
import { countIn, isGone, swapInside } from "./inside.js";
import { dressWords } from "./look.js";
import { readMarks } from "./marks.js";

/* The letters of a paragraph and the places they stand in. The editor keeps a paragraph as
   "runs", pieces whose letters look the same. A word can go over several of them, so
   whatever finds or changes words works on letters. */

/** The pieces with words, in order, also those in links and in fields to fill in. What
    somebody suggested to delete is left out, as if that had been accepted.
    @returns [{piece, text, link}] */
export function piecesOf(paragraph) {
  const pieces = [];
  const takeIn = (parent, link) => {
    for (let i = 0; i < parent.GetElementsCount(); i++) {
      const element = parent.GetElement(i);
      const type = element?.GetClassType?.();
      if (type === "hyperlink") takeIn(element, element.GetLinkedText());
      else if (type === "inlineLvlSdt") takeIn(element, link);
      else if (type === "run") {
        const text = element.GetText({ NewLineSeparator: "\n" });
        if (text && !isGone(element))
          pieces.push({ piece: element, text, link: link || null });
      }
    }
  };
  takeIn(paragraph, null);
  return pieces;
}

/** @returns [{letter, piece, at, link}], where `at` counts what is in the piece */
export function lettersOf(paragraph) {
  // Left alone, a range from the start of a point in a list says "1." first.
  const how = { Numbering: false, NewLineSeparator: "\n" };
  return piecesOf(paragraph).flatMap(({ piece, text, link }) => {
    const letters = [...text];
    const count = countIn(piece);
    if (count === letters.length)
      return letters.map((letter, at) => ({ letter, piece, at, link }));
    // Something without a letter stands in between, such as a picture.
    const placed = [];
    for (let at = 0; at < count; at++) {
      const letter = piece.GetRange(at, at + 1)?.GetText(how);
      if (letter) placed.push({ letter, piece, at, link });
    }
    return placed;
  });
}

export function textOf(letters) {
  return letters.map(({ letter }) => letter).join("");
}

/** The pieces that these letters go over, the last one first, so that changing one leaves
    the others where they are.
    @returns [{piece, from, to}] */
export function stretchesOf(letters) {
  const stretches = [];
  for (const { piece, at } of letters) {
    const last = stretches.at(-1);
    if (last?.piece === piece && last.to === at) last.to++;
    else stretches.push({ piece, from: at, to: at + 1 });
  }
  return stretches.reverse();
}

export function rangesOf(letters) {
  return stretchesOf(letters).map(({ piece, from, to }) =>
    piece.GetRange(from, to),
  );
}

/** @returns one range from the first of these letters to the last */
export function rangeOf(letters) {
  const [last, ...rest] = rangesOf(letters);
  return rest.reduce((all, range) => all.ExpandTo(range), last);
}

/** Puts words in the place of the letters `from` to `to`. They look like the last letter
    that goes, or like the one before when none goes. To make several changes, start with
    the last one. */
export function swapLetters(paragraph, { from, to, words }) {
  const letters = lettersOf(paragraph);
  const old = letters.slice(from, to);
  const isOnePiece = old.every(
    ({ piece, at }, i) => piece === old[0].piece && at === old[0].at + i,
  );
  if (old.length > 0 && isOnePiece && !Api.GetDocument().IsTrackRevisions()) {
    const [{ piece, at }] = old;
    swapInside(piece, { from: at, to: at + old.length, words });
    return;
  }
  if (words) {
    const [before, next] = [letters[from - 1], letters[from]];
    // Right behind a link the new words do not belong to it.
    const isBehind = before && (!before.link || before.link === next?.link);
    const [near, where] =
      to > from
        ? [letters[to - 1], "after"]
        : isBehind || !next
          ? [before, "after"]
          : [next, "before"];
    near.piece.GetRange(near.at, near.at + 1).AddText(words, where);
  }
  // Only looked up now. A range from before would have grown by the new words, and in
  // suggestions these would be gone as well.
  for (const range of rangesOf(lettersOf(paragraph).slice(from, to)))
    range.Delete();
}

/** Changes how letters look. */
export function dressLetters(letters, look) {
  const isSuggested = Api.GetDocument().IsTrackRevisions();
  // A whole piece needs no range, which takes longer the more there are.
  for (const { piece, from, to } of stretchesOf(letters))
    if (!isSuggested && to - from === countIn(piece)) dressWords(piece, look);
    else dressWords(piece.GetRange(from, to), look);
}

/** Adds pieces from readMarks at the end of a paragraph.
    @param look see dressWords in look.js, for all of it */
export function addPieces(paragraph, pieces, look = {}) {
  for (const { text, bold, italic, link } of pieces) {
    const run = Api.CreateRun();
    run.AddText(text);
    dressWords(run, look);
    if (bold) run.SetBold(true);
    if (italic) run.SetItalic(true);
    paragraph.AddElement(run);
    if (link) run.AddHyperlink(link);
  }
}

/** Gives a paragraph other words and leaves alone what stays the same.
    @param text with marks, see marks.js
    @param read what its words were when the agent read it, if it did. What somebody typed
    since then stays
    @returns the words that the agent now knows it to have */
export function rewriteWords(paragraph, text, read) {
  const pieces = readMarks(text);
  const asked = pieces.flatMap(({ text: words, bold, italic, link }) =>
    [...words].map((letter) => ({ letter, bold, italic, link })),
  );
  const before = lettersOf(paragraph);
  if (before.length === 0) {
    addPieces(paragraph, pieces);
    return textOf(asked);
  }
  // A look that all of it has belongs to the paragraph, and is not marked for an agent.
  const isAll = (has) => before.every(({ piece }) => has(piece) === true);
  const allBold = isAll((piece) => piece.GetBold());
  const allItalic = isAll((piece) => piece.GetItalic());
  const now = before.map(({ letter, piece, link }) => ({
    letter,
    bold: !allBold && piece.GetBold(),
    italic: !allItalic && piece.GetItalic(),
    link,
  }));
  const wanted =
    read === undefined ? asked : mergeLetters({ read, now, wanted: asked });

  for (const change of changesBetween(textOf(before), textOf(wanted)).reverse())
    swapLetters(paragraph, change);

  if (textOf(lettersOf(paragraph)) !== textOf(wanted))
    throw new Error(
      `The words of "${textOf(before).slice(0, 60)}" cannot be changed here`,
    );
  /** Sets what differs, for whole stretches of letters. The last one goes first, and the
      letters are looked up each time, as this can cut a piece in two.
      @param valueFor what a letter needs, or undefined */
  const mend = (valueFor, set) => {
    const letters = lettersOf(paragraph);
    const stretches = [];
    letters.forEach((letter, i) => {
      const value = valueFor(letter, wanted[i]);
      const last = stretches.at(-1);
      if (value === undefined) return;
      if (last?.to === i && last.value === value) last.to++;
      else stretches.push({ from: i, to: i + 1, value });
    });
    for (const { from, to, value } of stretches.reverse())
      set(letters.slice(from, to), value);
  };
  /** Nobody sees whether a space is bold, so none is changed back. */
  const differs = (letter, is, should) =>
    Boolean(is) === Boolean(should) || (!letter.trim() && !should)
      ? undefined
      : Boolean(should);
  if (!allBold)
    mend(
      ({ letter, piece }, { bold }) => differs(letter, piece.GetBold(), bold),
      (some, on) => dressLetters(some, { bold: on }),
    );
  if (!allItalic)
    mend(
      ({ letter, piece }, { italic }) =>
        differs(letter, piece.GetItalic(), italic),
      (some, on) => dressLetters(some, { italic: on }),
    );
  mend(
    (letter, { link }) => (link && link !== letter.link ? link : undefined),
    (some, link) => rangeOf(some).AddHyperlink(link),
  );
  return textOf(asked);
}
