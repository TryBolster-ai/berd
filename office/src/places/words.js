/* Finds words again in a text that others changed since.

   Somebody who may only comment cannot leave a mark in the file, and a hidden mark would
   go along to everyone the file is sent to. So a place is the words themselves and those
   around them. The same words often stand in a text many times. Then the ones with the
   same words around them are meant, and after that the nearest. When the words were
   changed, what now stands between their old neighbours is meant.

   Texts come as a list of paragraphs. Where one line ends and another begins makes no
   difference, nor how many spaces there are. */

/** How much of what is around the words is kept. */
export const AROUND = 48;
/** Of long selections only the beginning and the end are kept, and how long they were. */
const LONGEST_WORDS = 200;
/** The editor finds only so many letters in one go. */
const LONGEST_PIECE = 100;
/** Neighbours shorter than this are in every text. */
const TELLING = 12;
/** So much more than was there can stand between the old neighbours now. */
const ROOM = 200;

export const plain = (text) => text.replace(/\s+/g, " ").trim();

/** All of the text in one line, and where each paragraph begins in it. */
function lineUp(paragraphs) {
  const starts = [];
  let text = "";
  for (const paragraph of paragraphs) {
    starts.push(text.length);
    const words = plain(paragraph);
    if (words) text += `${words} `;
  }
  return { text, starts };
}

/** The last paragraph that begins at or before this letter. */
function paragraphAt(starts, at) {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle] <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}

function* placesOf(text, words) {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1))
    yield at;
}

const sameAtEnd = (a, b) => {
  let n = 0;
  while (n < a.length && n < b.length && a.at(-1 - n) === b.at(-1 - n)) n++;
  return n;
};
const sameAtStart = (a, b) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

function nearest(text, { words, before, after, at }) {
  let best = null;
  for (const start of placesOf(text, words)) {
    const end = start + words.length;
    const same =
      sameAtEnd(
        text.slice(Math.max(0, start - AROUND), start).trimEnd(),
        before,
      ) + sameAtStart(text.slice(end, end + AROUND).trimStart(), after);
    const far = Math.abs(start - at);
    if (!best || same > best.same || (same === best.same && far < best.far))
      best = { start, end, same, far };
  }
  return best;
}

/** Where the words were, when both neighbours are still there. */
function between(text, { words, before, after }) {
  if (before.length < TELLING || after.length < TELLING) return null;
  for (const found of placesOf(text, before)) {
    const start = found + before.length;
    const end = text.indexOf(after, start);
    if (end >= 0 && end - start <= words.length + ROOM) return { start, end };
  }
  return null;
}

/** Where a long selection ends now: at the same last words, those that are nearest to
    where they would be if nobody had written in between. */
function endOf(text, { start, end }, { last, length = 0 }) {
  if (!last) return end;
  let best = end;
  let far = Number.POSITIVE_INFINITY;
  for (const at of placesOf(text.slice(start), last)) {
    const until = start + at + last.length;
    const off = Math.abs(until - start - length);
    if (until < end || off >= far) continue;
    best = until;
    far = off;
  }
  return best;
}

/** The part of these words that is in one paragraph, for the editor to look for. */
function pieceIn({ text, starts }, paragraph, from, to) {
  const words = text.slice(from, to).trim();
  const own = text.slice(starts[paragraph], from);
  return { paragraph, nth: [...placesOf(own, words || "\n")].length, words };
}

/**
 * @param place {words, before, after, at, last, length}, as `placeOfWords` gives them
 * @returns {{paragraph, nth, words, last?} | null} the words that are there now, in which
 *   paragraph they begin, and how many times that paragraph has them before. `last` says
 *   the same of the last words, when there are more than the editor can look for at once.
 */
export function findWords(paragraphs, place) {
  const wanted = { before: "", after: "", at: 0, ...place };
  if (!wanted.words) return null;
  const all = lineUp(paragraphs);
  const { text, starts } = all;
  const same = nearest(text, wanted);
  // The same words somewhere else are not what was meant, when the ones that were are
  // known by their neighbours to say something else now.
  const isSure = same?.same >= TELLING;
  // A short word is in every text, so without its neighbours it is another one.
  const isLikely =
    wanted.words.length >= TELLING ||
    same?.same >= TELLING / 2 ||
    !(wanted.before || wanted.after);
  const found =
    (isSure && same) || between(text, wanted) || (isLikely && same) || null;
  if (!found) return null;
  const { start } = found;
  const end = endOf(text, found, wanted);
  const paragraph = paragraphAt(starts, start);
  const own = Math.min(end, starts[paragraph + 1] ?? text.length);
  const first = pieceIn(
    all,
    paragraph,
    start,
    Math.min(own, start + LONGEST_PIECE),
  );
  if (end - start <= LONGEST_PIECE && end <= own) return first;
  const until = text.slice(0, end).trimEnd().length;
  const ending = paragraphAt(starts, until - 1);
  const from = Math.max(start, starts[ending], until - LONGEST_PIECE);
  return { ...first, last: pieceIn(all, ending, from, until) };
}

/**
 * What to keep of words that somebody selected, to find them again.
 *
 * @param from the paragraph they begin in, and how many letters into it, more or less:
 *   the editor also counts things that are not letters
 */
export function placeOfWords(paragraphs, { words, paragraph, into }) {
  const { text, starts } = lineUp(paragraphs);
  // Around a table the editor can give more than was selected. Its first line is right.
  const selected = [words, firstLine(words)].map(plain);
  const whole = selected.find((one) => text.includes(one)) ?? selected[1];
  const wanted = whole.slice(0, LONGEST_WORDS);
  const near = (starts[paragraph] ?? 0) + into;
  let at = near;
  let far = Number.POSITIVE_INFINITY;
  for (const start of placesOf(text, wanted))
    if (Math.abs(start - near) < far) {
      at = start;
      far = Math.abs(start - near);
    }
  const end = at + wanted.length;
  const place = {
    words: wanted,
    before: text.slice(Math.max(0, at - AROUND), at).trim(),
    after: text.slice(end, end + AROUND).trim(),
    at,
  };
  if (whole.length <= LONGEST_WORDS) return place;
  return {
    ...place,
    last: whole.slice(-LONGEST_PIECE).trim(),
    length: whole.length,
  };
}

const firstLine = (text) =>
  text.split(/[\r\n]+/).find((line) => line.trim()) ?? "";

/** What to keep of something without words, such as a picture: what is said around the
    paragraph it is in. */
export function placeOfParagraph(paragraphs, paragraph) {
  const { text, starts } = lineUp(paragraphs);
  const at = starts[paragraph] ?? 0;
  return {
    before: text.slice(Math.max(0, at - AROUND), at).trim(),
    after: text.slice(at, at + AROUND).trim(),
    at,
  };
}

/** @param among the paragraphs that it can be
    @returns which of them has the same words around it, or null when none has */
export function findParagraph(paragraphs, among, { before, after, at }) {
  const { text, starts } = lineUp(paragraphs);
  let best = null;
  for (const paragraph of among) {
    const start = starts[paragraph];
    const same =
      sameAtEnd(
        text.slice(Math.max(0, start - AROUND), start).trimEnd(),
        before,
      ) + sameAtStart(text.slice(start, start + AROUND), after);
    const far = Math.abs(start - at);
    if (!best || same > best.same || (same === best.same && far < best.far))
      best = { paragraph, same, far };
  }
  const isAlone = !before && !after;
  return best && (best.same > 0 || isAlone) ? best.paragraph : null;
}
