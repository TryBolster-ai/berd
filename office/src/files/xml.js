/* Whether some XML is in order. Only that: nothing is read from it, and nothing is made of
   it, so a sheet of a hundred megabytes needs no more room than its text. */

/** What can come next: text, a sign written as `&amp;`, a note, or a tag. There is no
    `<!DOCTYPE` here on purpose. Office programs refuse a file with one as well: with it a
    few letters can stand for gigabytes, or for another file. */
const NEXT =
  /[^<&]+|&(?:#\d+|#x[\da-fA-F]+|amp|lt|gt|quot|apos);|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([^\s/<>!?="'&]+)(?:\s+[^\s/<>="']+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*(\/?)>/y;

/** Whether every tag is closed where it should be, and nothing in between is broken. */
export function isInOrder(text) {
  const open = [];
  let isOver = false;
  // The mark that says how a text is written.
  NEXT.lastIndex = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (NEXT.lastIndex < text.length) {
    const found = NEXT.exec(text);
    if (!found) return false;
    const [, isEnd, name, isAll] = found;
    if (!name) continue;
    if (isOver) return false;
    if (isEnd) {
      if (open.pop() !== name) return false;
    } else if (!isAll) open.push(name);
    isOver = open.length === 0;
  }
  return isOver;
}
