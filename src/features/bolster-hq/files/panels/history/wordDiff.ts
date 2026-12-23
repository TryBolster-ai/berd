import { align, alignMiddle, type Step } from "./align";
import {
  lookOf,
  type PageMark,
  type PageNode,
  sameLook,
  type Token,
} from "./pageTree";

/** A stretch of text and what happened to it. */
export interface Piece {
  /** "restyled" is the same words that look different, such as bold ones. */
  change: "same" | "added" | "removed" | "restyled";
  text: string;
  marks: PageMark[];
  /** Something in the text that is not text: a line break, a mention. */
  atom?: PageNode;
  /** Whose change it is, or null when several people could have made it. */
  author: string | null;
  /** The first piece of one change. Set by pageDiff.ts. */
  starts?: boolean;
}

const hasWord = (token: Token) =>
  Boolean(token.atom) || /[\p{L}\p{N}]/u.test(token.text);
const sameText = (a: Token, b: Token) => a.text === b.text;

/** The only person who worked on it, who then made every change in it. */
export const onlyOne = (authors: string[]) =>
  authors.length === 1 ? authors[0] : null;

/** Whoever is in the list most often, of the people who worked on this version.
    Anyone else wrote those letters before. */
export function mostOf(writers: (string | null)[], authors: string[]) {
  const counts = new Map<string, number>();
  for (const w of writers)
    if (w && authors.includes(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? onlyOne(authors);
}

/** Adds to the last piece when it goes on in the same way. */
function push(pieces: Piece[], piece: Piece) {
  const last = pieces.at(-1);
  if (
    last &&
    !last.atom &&
    !piece.atom &&
    last.change === piece.change &&
    last.author === piece.author &&
    sameLook(last.marks, piece.marks)
  )
    last.text += piece.text;
  else pieces.push(piece);
}

const pushToken = (
  pieces: Piece[],
  { atom, parts }: Token,
  change: Piece["change"],
  author: string | null,
) => {
  if (atom) push(pieces, { change, text: "", marks: [], atom, author });
  for (const part of parts) push(pieces, { change, ...part, author });
};

/** Text that is all new, all gone or all the same. */
export function wholeText(
  tokens: Token[],
  change: "same" | "added" | "removed",
  authors: string[],
): Piece[] {
  if (change === "added") return replaced([], tokens, authors);
  const pieces: Piece[] = [];
  const author = change === "removed" ? onlyOne(authors) : null;
  for (const token of tokens) pushToken(pieces, token, change, author);
  return pieces;
}

/** What changed in some text, by whole words, because half a word is hard to
    read. */
export function diffWords(
  before: Token[],
  after: Token[],
  authors: string[],
): Piece[] {
  const steps = wholeChanges(
    alignMiddle(before, after, sameText, (b, a) =>
      // Words count more than what is between them, longer ones a little more.
      align(b, a, (x, y) =>
        !sameText(x, y) ? 0 : hasWord(x) ? 1 + x.text.length / 100 : 0.1,
      ),
    ),
  );
  const pieces: Piece[] = [];
  let gone: Token[] = [];
  let added: Token[] = [];
  const endGap = () => {
    for (const piece of replaced(gone, added, authors)) push(pieces, piece);
    gone = [];
    added = [];
  };
  for (const [b, a] of steps) {
    if (b && a) {
      endGap();
      const changed = lookOf(b.parts) !== lookOf(a.parts);
      pushToken(
        pieces,
        a,
        changed ? "restyled" : "same",
        changed ? onlyOne(authors) : null,
      );
    } else if (b) gone.push(b);
    else if (a) added.push(a);
  }
  endGap();
  return pieces;
}

/** A sentence that was rewritten still has the same spaces. They are part of the
    change, or it would read as many small ones. */
function wholeChanges(steps: Step<Token>[]): Step<Token>[] {
  const out: Step<Token>[] = [];
  let between: [Token, Token][] = [];
  let changing = false;
  for (const step of steps) {
    const [b, a] = step;
    if (b && a) {
      if (changing && !hasWord(a)) {
        between.push([b, a]);
        continue;
      }
      out.push(...between, step);
      changing = false;
    } else {
      out.push(
        ...between.flatMap(([x, y]): Step<Token>[] => [
          [x, null],
          [null, y],
        ]),
        step,
      );
      changing = true;
    }
    between = [];
  }
  return [...out, ...between];
}

/** Some words, and what took their place. */
function replaced(gone: Token[], added: Token[], authors: string[]): Piece[] {
  const pieces: Piece[] = [];
  for (const token of gone)
    pushToken(pieces, token, "removed", onlyOne(authors));
  const fresh = freshLetters(gone, added);
  let at = 0;
  let last: string | null = null;
  for (const token of added) {
    const letters = fresh.slice(at, at + token.writers.length);
    at += token.writers.length;
    const typed = token.writers.filter((_, i) => letters[i]);
    const author: string | null =
      last && !token.text.trim()
        ? last
        : mostOf(typed.length > 0 ? typed : token.writers, authors);
    pushToken(pieces, token, "added", author);
    last = author;
  }
  return pieces;
}

/** Which letters of the new words were typed for this change. Whoever puts right
    one letter of a word did not write the rest of it. */
function freshLetters(gone: Token[], added: Token[]): boolean[] {
  const letters = (tokens: Token[]) =>
    tokens.flatMap((t) =>
      t.atom
        ? []
        : t.text.split("").map((l, i) => ({ l, by: t.writers[i] ?? null })),
    );
  return align(letters(gone), letters(added), (a, b) =>
    // The same letter from someone else was typed again.
    a.l === b.l && (a.by === b.by || !a.by || !b.by) ? 1 : 0,
  )
    .filter(([, a]) => a !== null)
    .map(([b]) => b === null);
}
