/* Finding words in a text file, and finding a quote again. */

export interface Found {
  from: number;
  to: number;
}

/** More than anyone steps through. Keeps a search for "e" quick. */
export const MOST_FOUND = 5_000;

/** Every place that has these words, capitals or not. A capital in what they look
    for makes it exact, so that nobody has to find a switch for it. */
export function findAll(text: string, words: string): Found[] {
  if (!words) return [];
  const exact = words !== words.toLowerCase();
  // Not a RegExp of the whole text in lower case: some letters change length.
  const pattern = new RegExp(
    words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    exact ? "gu" : "giu",
  );
  const found: Found[] = [];
  for (const match of text.matchAll(pattern)) {
    found.push({ from: match.index, to: match.index + match[0].length });
    if (found.length === MOST_FOUND) break;
  }
  return found;
}

/** The first at or after a place, or the first of all. -1 when there are none. */
export function nextFrom(found: Found[], at: number): number {
  const i = found.findIndex((f) => f.from >= at);
  return i < 0 && found.length > 0 ? 0 : i;
}

/** A place someone commented on. `line` only helps to choose between equal quotes. */
export interface TextAnchor {
  quote: string;
  line: number;
}

export const isTextAnchor = (v: unknown): v is TextAnchor =>
  typeof (v as TextAnchor | null)?.quote === "string" &&
  typeof (v as TextAnchor).line === "number";

/** Where the quote is now: the one closest to where it was. Null when it is gone. */
export function findQuote(
  text: string,
  { quote }: TextAnchor,
  near: number,
): Found | null {
  if (!quote) return null;
  let best: number | null = null;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1))
    if (best === null || Math.abs(at - near) < Math.abs(best - near)) best = at;
  return best === null ? null : { from: best, to: best + quote.length };
}
