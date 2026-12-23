import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/** What most people read of a text in a minute. */
const WORDS_A_MINUTE = 230;

/** Also right for languages without spaces between words, such as Japanese. */
export function countWords(doc: ProseMirrorNode): number {
  const text = doc.textBetween(0, doc.content.size, "\n", " ");
  if (typeof Intl.Segmenter === "undefined")
    return text.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  let words = 0;
  for (const part of new Intl.Segmenter(undefined, {
    granularity: "word",
  }).segment(text))
    if (part.isWordLike) words++;
  return words;
}

export function lengthText(words: number) {
  const count = `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;
  return words === 0
    ? count
    : `${count}, ${Math.max(1, Math.round(words / WORDS_A_MINUTE))} min read`;
}
