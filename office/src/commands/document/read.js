import { blocksOf, cellsOf, isTable, paragraphsIn } from "./blocks.js";
import { wordsIn } from "./finding.js";
import { breaksPage } from "./inside.js";
import { lettersOf, piecesOf, textOf } from "./letters.js";
import { listOf } from "./lists.js";
import { writeMarks } from "./marks.js";

/* The document as an agent reads it: short, but with everything it needs to name a place
   and to write in the same way. Each paragraph and table has a number, which the steps
   use. */

/** The words of a paragraph with their marks. What all of them have is left out: it
    belongs to the paragraph, and `rewrite` keeps it.
    @returns {text, bold, italic} */
export function markedText(paragraph) {
  const pieces = piecesOf(paragraph).map(({ piece, text, link }) => ({
    text,
    bold: piece.GetBold() === true,
    italic: piece.GetItalic() === true,
    link,
  }));
  const seen = pieces.filter(({ text }) => text.trim());
  const isAll = (look) => seen.length > 0 && seen.every((one) => one[look]);
  const [bold, italic] = [isAll("bold"), isAll("italic")];
  return {
    text: writeMarks(
      pieces.map((one) => ({
        ...one,
        bold: one.bold && !bold,
        italic: one.italic && !italic,
      })),
    ),
    bold,
    italic,
  };
}

/** The formulas in a paragraph. They are not among its words, as no step can write one. */
export function formulaIn(paragraph) {
  const [all, words] = [true, false].map((isWithFormulas) =>
    paragraph.GetText({ Numbering: false, Math: isWithFormulas }),
  );
  if (all === words) return "";
  let from = 0;
  while (all[from] === words[from]) from++;
  let end = 0;
  while (
    end < words.length - from &&
    all[all.length - 1 - end] === words[words.length - 1 - end]
  )
    end++;
  return all.slice(from, all.length - end).trim();
}

/** What stands in [ ] before a paragraph, after its number. */
export function kindOf(paragraph, { bold, italic }) {
  const isGone =
    piecesOf(paragraph).length === 0 &&
    paragraph.GetText({ Numbering: false }).trim() !== "";
  if (isGone && paragraph.GetAllImages().length === 0 && !formulaIn(paragraph))
    return "suggested to be deleted";
  const style = paragraph.GetStyle()?.GetName() ?? "Normal";
  const list = listOf(paragraph);
  const align = paragraph.GetJc();
  const formula = formulaIn(paragraph);
  return [
    !/^(normal|list paragraph)$/i.test(style) && style,
    list && (list.kind === "bullet" ? "bullet" : `number ${list.mark}`),
    list?.level > 0 && !/^heading/i.test(style) && `level ${list.level + 1}`,
    bold && "bold",
    italic && "italic",
    /^(center|right)$/.test(align) && align,
    paragraph.GetAllImages().length > 0 && "with a picture",
    piecesOf(paragraph).some(({ piece }) => breaksPage(piece)) &&
      "with a page break",
    formula && `with the formula ${formula}`,
  ]
    .filter(Boolean)
    .join(", ");
}

export function readTable(table, number, mark) {
  const rows = cellsOf(table);
  const columns = Math.max(...rows.map((cells) => cells.length));
  const said = rows.map((cells, r) => {
    const words = cells.map((cell) =>
      blocksOf(cell.GetContent())
        .map((block) =>
          isTable(block)
            ? "(a table)"
            : markedText(block).text.replace(/\|/g, "\\|"),
        )
        .join("<br>"),
    );
    return `row ${r + 1}: ${words.join(" | ")}`;
  });
  return `[${number} table, ${rows.length} rows, ${columns} columns${mark}]\n${said.join("\n")}`;
}

/** Which blocks the person has selected, or has the cursor in. */
export function whereTheyAre() {
  const doc = Api.GetDocument();
  const idsOf = (paragraphs) =>
    new Set(paragraphs.map((paragraph) => paragraph.GetInternalId()));
  const range = doc.GetRangeBySelect();
  const isSelected = Boolean(range?.GetText()?.trim());
  const cursor = doc.GetCurrentParagraph();
  return {
    word: isSelected ? "selected" : "cursor here",
    ids: idsOf(isSelected ? range.GetAllParagraphs() : cursor ? [cursor] : []),
  };
}

/** What stands above or below the pages, with the numbers that count as the steps for it
    write them. */
export function readEdge(paragraph) {
  let text = "";
  for (let i = 0; i < paragraph.GetElementsCount(); i++) {
    const element = paragraph.GetElement(i);
    const said = element?.GetText?.() ?? element?.GetDisplayedText?.() ?? "";
    if (said || element?.GetClassType?.() !== "run") {
      text += said;
      continue;
    }
    const inside = element.ToJSON();
    if (inside.includes('"pgNum"')) text += "{page}";
    else if (inside.includes('"instrText"')) text += "{pages}";
  }
  return text;
}

/** Everything around the text that has words of its own. */
export function readRest() {
  const doc = Api.GetDocument();
  const [part] = doc.GetSections();
  const wordsOf = (content) =>
    blocksOf(content).flatMap(paragraphsIn).map(wordsIn).join("\n").trim();
  const cm = (twips) => Math.round(twips / 56.7) / 10;
  const [width, height] = [part.GetPageWidth(), part.GetPageHeight()].map(cm);
  const margins = ["Top", "Right", "Bottom", "Left"].map((side) =>
    cm(part[`GetPageMargin${side}`]()),
  );
  const edge = (which) => {
    const content = part[`Get${which}`]("default", false);
    const text =
      content &&
      blocksOf(content).flatMap(paragraphsIn).map(readEdge).join("\n").trim();
    return text ? `${which}: ${text}` : null;
  };
  const boxes = doc
    .GetAllShapes()
    .map((shape) => shape.GetDocContent())
    .filter(Boolean)
    .map(wordsOf)
    .filter(Boolean);
  const comments = doc
    .GetAllComments()
    .filter((comment) => !comment.IsSolved())
    .map(
      (comment) =>
        `Comment by ${comment.GetAuthorName()} on "${(comment.GetQuoteText() ?? "").trim()}": ${comment.GetText()}`,
    );
  const suggested = Object.entries(doc.GetReviewReport())
    .filter(([, changes]) => Array.isArray(changes))
    .map(([who, changes]) => `${who} (${changes.length})`);
  return [
    `Pages: ${width} × ${height} cm, margins ${margins.join(", ")} cm (top, right, bottom, left)`,
    edge("Header"),
    edge("Footer"),
    ...doc
      .GetFootnotesFirstParagraphs()
      .map((note, i) => `Footnote ${i + 1}: ${wordsIn(note).trim()}`),
    ...boxes.map((text) => `Text box: ${text}`),
    ...comments,
    suggested.length > 0 &&
      `Suggested changes that nobody has accepted or rejected yet: ${suggested.join(", ")}. Above you see the document as if they were accepted.`,
  ].filter(Boolean);
}

/** Leaves out paragraphs when a document is so long that nobody could read it at once.
    Headings stay, and so do the part around the person's place and the beginning.
    @param entries [{number, said, isHeading, isTheirs}] */
export function shorten(entries, most) {
  const sizes = entries.map(({ said }) => said.length + 1);
  let left = most;
  if (sizes.reduce((all, one) => all + one, 0) <= most)
    return entries.map(({ said }) => said);
  const kept = new Set();
  const keep = (i) => {
    if (kept.has(i) || !entries[i] || sizes[i] > left) return;
    kept.add(i);
    left -= sizes[i];
  };
  const NEAR = 60;
  entries.forEach(({ isHeading }, i) => {
    if (isHeading) keep(i);
  });
  const theirs = entries.findIndex(({ isTheirs }) => isTheirs);
  if (theirs >= 0)
    for (let far = 0; far <= NEAR; far++) {
      keep(theirs + far);
      keep(theirs - far);
    }
  for (let i = 0; i < entries.length; i++) keep(i);
  const said = [];
  for (let i = 0; i < entries.length; i++) {
    if (kept.has(i)) {
      said.push(entries[i].said);
      continue;
    }
    const from = entries[i].number;
    while (i + 1 < entries.length && !kept.has(i + 1)) i++;
    said.push(`[${from}-${entries[i].number} left out, too long to show]`);
  }
  return said;
}

/** @returns {text, shown}, where `shown` is what blocks.js needs to find a number again */
export function readDocument() {
  // The server cuts off everything after 200,000 letters, without a look at what it is.
  const MOST = 180_000;
  const blocks = blocksOf(Api.GetDocument());
  const { ids, word } = whereTheyAre();
  const entries = [];
  for (const [i, block] of blocks.entries()) {
    const number = i + 1;
    const isTheirs = paragraphsIn(block).some((p) =>
      ids.has(p.GetInternalId()),
    );
    const mark = isTheirs ? `, ${word}` : "";
    if (isTable(block)) {
      const said = readTable(block, number, mark);
      entries.push({ number, isTheirs, said });
      continue;
    }
    const words = markedText(block);
    const kind = kindOf(block, words);
    const before = entries.at(-1);
    // Written by the editor from the headings, so nobody has to read it.
    if (/^toc \d/i.test(kind)) {
      if (before?.isContents) before.to = number;
      else entries.push({ number, to: number, isContents: true });
      continue;
    }
    entries.push({
      number,
      isTheirs,
      isHeading: /^(heading|title)/i.test(kind),
      said: `[${number}${kind && ` ${kind}`}${mark}] ${words.text}`.trimEnd(),
    });
  }
  for (const entry of entries)
    if (entry.isContents)
      entry.said = `[${entry.number}-${entry.to} table of contents]`;
  return {
    text: [
      "(Every paragraph and table has its number in [ ] in front, with what it is. That is not part of its words. In the words, **bold**, *italic* and [links](https://…) are marked, <br> is a line break, and a \\ stands before a sign that is only a sign.)",
      ...shorten(entries, MOST),
      "",
      ...readRest(),
    ].join("\n"),
    shown: blocks.map((block) => ({
      id: block.GetInternalId(),
      words: isTable(block) ? undefined : textOf(lettersOf(block)),
    })),
  };
}
