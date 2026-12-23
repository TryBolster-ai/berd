import { blocksOf, paragraphAt, paragraphsIn } from "./blocks.js";
import { lettersOf, piecesOf, rangeOf } from "./letters.js";
import { withoutMarks } from "./marks.js";

/* Finding words. The editor has a search of its own, but it takes quotes and dashes for
   exactly what they are, and lights up everything it finds. */

export function wordsIn(paragraph) {
  return piecesOf(paragraph)
    .map(({ text }) => text)
    .join("");
}

/** Where words are in a text, in letters, from the first to the last. People and programs
    write quotes, dashes and spaces in several ways, and mean the same.
    @param how `isWhole` leaves out "hole" in "whole"
    @returns [{from, to}] */
export function placesOf(words, text, { anyCase = false, isWhole = false }) {
  const same = {
    "‘": "'",
    "’": "'",
    "“": '"',
    "”": '"',
    "„": '"',
    "–": "-",
    "—": "-",
    "\u00a0": " ",
    "\u202f": " ",
  };
  const plain = (all) =>
    [...all].map((letter) => {
      const one = same[letter] ?? letter;
      return anyCase ? one.toLowerCase() : one;
    });
  const what = plain(words);
  const letters = plain(text);
  const goesOn = (one, next) =>
    /[\p{L}\p{N}]/u.test(one ?? "") && /[\p{L}\p{N}]/u.test(next ?? "");
  const found = [];
  if (what.length === 0) return found;
  for (let at = 0; at + what.length <= letters.length; at++) {
    if (!what.every((letter, i) => letters[at + i] === letter)) continue;
    const end = at + what.length;
    const isPart =
      goesOn(letters[at - 1], what[0]) || goesOn(what.at(-1), letters[end]);
    if (isWhole && isPart) continue;
    found.push({ from: at, to: end });
    at = end - 1;
  }
  return found;
}

/** Every paragraph that has words, wherever it is. Those above and below the pages, in
    footnotes and in boxes come last. */
export function allParagraphs() {
  const doc = Api.GetDocument();
  const edges = doc
    .GetSections()
    .flatMap((part) =>
      ["default", "title", "even"].flatMap((which) => [
        part.GetHeader(which, false),
        part.GetFooter(which, false),
      ]),
    );
  const boxes = doc.GetAllShapes().map((shape) => shape.GetDocContent());
  return [
    ...[doc, ...edges, ...boxes]
      .filter(Boolean)
      .flatMap((content) => blocksOf(content).flatMap(paragraphsIn)),
    ...doc.GetFootnotesFirstParagraphs(),
    ...doc.GetEndNotesFirstParagraphs(),
  ];
}

/** Finds words in some paragraphs: just like that, else as parts of other words, else with
    other capitals. An agent that means "hole" gets no "whole", and one that means "colour"
    still gets "colourful" when that is all there is.
    @returns [{paragraph, places}] */
export function find(words, paragraphs) {
  const all = paragraphs.map((paragraph) => ({
    paragraph,
    text: wordsIn(paragraph),
  }));
  for (const how of [{ isWhole: true }, {}, { anyCase: true }]) {
    const found = all
      .map(({ paragraph, text }) => ({
        paragraph,
        places: placesOf(words, text, how),
      }))
      .filter(({ places }) => places.length > 0);
    if (found.length > 0) return found;
  }
  return [];
}

/** The first paragraph or table that has these words. */
export function blockWith(words) {
  const all = blocksOf(Api.GetDocument());
  const [first] = find(withoutMarks(words), all.flatMap(paragraphsIn));
  if (!first) throw new Error(`Nothing in the document says "${words}"`);
  const id = first.paragraph.GetInternalId();
  return all.find((block) =>
    paragraphsIn(block).some((one) => one.GetInternalId() === id),
  );
}

/** The first place that has these words, as one range.
    @param number of the paragraph, when it is known */
export function rangeWith(words, number) {
  const where = number === undefined ? allParagraphs() : [paragraphAt(number)];
  if (words === undefined) return where[0].GetRange();
  const [found] = find(withoutMarks(words), where);
  if (!found)
    throw new Error(
      `Nothing ${number === undefined ? "in the document" : `in paragraph ${number}`} says "${words}"`,
    );
  const [{ from, to }] = found.places;
  return rangeOf(lettersOf(found.paragraph).slice(from, to));
}
