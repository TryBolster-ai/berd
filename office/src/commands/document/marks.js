/* How bold, italic and links are written in the text that agents read and write. It is
   what everybody knows from Markdown: **bold**, *italic*, [words](address). Everything
   else about how words look has a field of its own in a step. A backslash stands before a
   sign that is only a sign, and <br> is a new line in the same paragraph. */

/** @returns the words as pieces that look the same: {text, bold, italic, link} */
export function readMarks(text, look = {}) {
  const forms =
    /\\([\\*[\]])|\*\*\*(?=\S)(.+?)(?<=[^\s\\])\*\*\*|\*\*(?=\S)(.+?)(?<=[^\s\\])\*\*|\*(?=[^\s*])(.+?)(?<=[^\s\\])\*(?!\*)|\[((?:\\.|[^\]\\])+)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)*)\)/gsu;
  const pieces = [];
  const add = (words) => {
    const plain = words.replace(/<br\s*\/?>/g, "\n");
    if (plain) pieces.push({ ...look, text: plain });
  };
  let end = 0;
  for (const found of text.matchAll(forms)) {
    const [all, sign, both, bold, italic, words, link] = found;
    add(text.slice(end, found.index));
    end = found.index + all.length;
    if (sign) add(sign);
    else if (both)
      pieces.push(...readMarks(both, { ...look, bold: true, italic: true }));
    else if (bold) pieces.push(...readMarks(bold, { ...look, bold: true }));
    else if (italic)
      pieces.push(...readMarks(italic, { ...look, italic: true }));
    else pieces.push(...readMarks(words, { ...look, link }));
  }
  add(text.slice(end));
  return pieces;
}

/** The other way around. */
export function writeMarks(pieces) {
  const joined = [];
  for (const { text, bold, italic, link } of pieces) {
    if (!text) continue;
    const last = joined.at(-1);
    // A space has no look of its own, and marks do not work around one.
    const isSame =
      last &&
      (last.link ?? null) === (link ?? null) &&
      (!text.trim() ||
        (Boolean(last.bold) === Boolean(bold) &&
          Boolean(last.italic) === Boolean(italic)));
    if (isSame) last.text += text;
    else joined.push({ text, bold, italic, link });
  }
  return joined
    .map(({ text, bold, italic, link }) => {
      const [, before, words, after] = /^(\s*)(.*?)(\s*)$/s.exec(text);
      const signs = words
        .replace(/[\\*]/g, "\\$&")
        .replace(/\[(?=[^\]]*\]\()/g, "\\[");
      if (!words) return before + after;
      const mark = (bold ? "**" : "") + (italic ? "*" : "");
      const marked = `${mark}${signs}${mark}`;
      return `${before}${link ? `[${marked}](${link})` : marked}${after}`;
    })
    .join("")
    .replace(/\n/g, "<br>");
}

/** Only the words, for looking them up. */
export function withoutMarks(text) {
  return readMarks(text)
    .map((piece) => piece.text)
    .join("");
}
