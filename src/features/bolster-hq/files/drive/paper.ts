/* The start of a page as a small picture of itself. Not the page editor, which would
   be far too slow for a grid of them: only what can be told apart at this size. */

export interface PaperLine {
  text: string;
  look: "heading" | "item" | "text";
}

const MOST_LINES = 14;

/** Marks that say how words look, and not what they say. */
const withoutMarks = (line: string) =>
  line
    .replace(/<[^>]+>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/\\([^\w\s])/g, "$1")
    .trim();

export function paperLines(markdown: string): PaperLine[] {
  const lines: PaperLine[] = [];
  for (const line of markdown.split("\n")) {
    if (lines.length === MOST_LINES) break;
    const heading = /^\s*#{1,6}\s+(.*)/.exec(line);
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?(.*)/.exec(line);
    const text = withoutMarks((heading ?? item)?.[1] ?? line);
    // Lines and the edges of tables and code say nothing here.
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    lines.push({
      text: item ? `• ${text}` : text.replace(/^>\s*/, ""),
      look: heading ? "heading" : item ? "item" : "text",
    });
  }
  return lines;
}
