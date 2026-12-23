import type { Wish } from "./orders";

/* What the agent is told. The box shows short words, and what a model needs to know
   besides, such as the form of the answer, is added here. */

export interface Asked {
  wish: Wish;
  /** The text is a part of a line, so the answer has to fit in there. */
  inLine: boolean;
  /** An answer they wanted to be different, and how. */
  after?: { answer: string; change: string };
}

const IN_LINE =
  "The text is part of a line. Answer with that part only, on one line: no heading, no list, nothing before or after it.";

export function instructionFor({ wish, inLine, after }: Asked): string {
  return [
    wish.text,
    inLine && wish.keeps && IN_LINE,
    after &&
      `You already answered with this:\n<answer>\n${after.answer}\n</answer>\n\nThey want it to be different: ${after.change}\n\nAnswer with the whole text once more, changed as they ask.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const wordsOf = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** How many of the words two texts have to have in common. */
const MOSTLY = 0.4;

/**
 * Whether an answer is their text in another form, to take its place, and not something
 * about it.
 *
 * An order of ours says so itself. What they asked in their own words can be either, as
 * with "warmer please" and "who is this for", so there the words of the answer tell. In
 * doubt it is not, because then nothing of theirs goes.
 */
export function isTheirText(asked: Asked, text: string, answer: string) {
  const { keeps, tells } = asked.wish;
  if (tells || !text) return false;
  if (keeps) return true;
  const theirs = wordsOf(text);
  const words = wordsOf(answer);
  const left = new Map<string, number>();
  for (const word of theirs) left.set(word, (left.get(word) ?? 0) + 1);
  let both = 0;
  for (const word of words) {
    const more = left.get(word) ?? 0;
    if (more > 0) both += 1;
    left.set(word, more - 1);
  }
  return both > 0 && (2 * both) / (theirs.length + words.length) >= MOSTLY;
}

/** Models sometimes wrap all they say in a code fence, which is not part of it. */
export function withoutFence(answer: string): string {
  const text = answer.trim();
  const fence = /^(`{3,})(?:markdown|md)?[ \t]*\n([\s\S]*?)(?:\n\1)?$/.exec(
    text,
  );
  return fence && !fence[2].includes(`\n${fence[1]}`) ? fence[2] : text;
}

/** For text inside a code block, where the fence and the language are not wanted. */
export function codeIn(answer: string): string {
  const fence = /^`{3,}[^\n]*\n([\s\S]*?)(?:\n`{3,}\s*)?$/.exec(answer.trim());
  return fence ? fence[1] : answer.trim();
}
