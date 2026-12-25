/** Everything without a shape of its own, but not a tab or the end of a line. */
const HIDDEN = /(?!\t|\n|\r(?:\n|$))[\p{Cc}\p{Cf}]/gu;

/**
 * Characters that can not be seen, or that turn the text around them, let a
 * command or a changed line look like another one. Where a person decides
 * about it they are written out, for example as `\u{202e}`.
 */
export function writeOutHidden(text: string): string {
  return text.replace(
    HIDDEN,
    (character) => `\\u{${character.codePointAt(0)?.toString(16)}}`,
  );
}
