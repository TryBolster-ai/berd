import {
  blockAt,
  blocksOf,
  isTable,
  numbers,
  numbersIn,
  paragraphAt,
  paragraphsIn,
  putIn,
} from "./blocks.js";
import { allParagraphs, find } from "./finding.js";
import { endsPart } from "./inside.js";
import {
  addPieces,
  dressLetters,
  lettersOf,
  rewriteWords,
  swapLetters,
} from "./letters.js";
import { makeList } from "./lists.js";
import { dressParagraph, dressPr, styleOf } from "./look.js";
import { readMarks, withoutMarks } from "./marks.js";

/* Steps for the text itself. */

/** @param like a paragraph to look like, for lines that go on where it ends */
export function newParagraph(text, { style, ...look }, like) {
  const paragraph = Api.CreateParagraph();
  if (style !== undefined) paragraph.SetStyle(styleOf(style));
  else if (like?.GetStyle()) paragraph.SetStyle(like.GetStyle());
  addPieces(paragraph, readMarks(text), look);
  dressParagraph(paragraph, look);
  return paragraph;
}

export function times(count) {
  return count === 1 ? "once" : `${count} times`;
}

export const TEXTS = {
  addText: {
    run: ({ paragraphs, after }) => {
      const lines = paragraphs.flatMap((one) => {
        const { text = "", ...look } =
          typeof one === "string" ? { text: one } : one;
        return String(text)
          .split("\n")
          .filter((line, _, all) => line.trim() || all.length === 1)
          .map((line) => ({ text: line, look }));
      });
      const made = lines.map(({ text, look }) => ({
        look,
        paragraph: newParagraph(text, look),
      }));
      putIn(
        after,
        made.map(({ paragraph }) => paragraph),
      );
      // Points that stand together are one list.
      for (let i = 0; i < made.length; ) {
        const { list } = made[i].look;
        let end = i + 1;
        while (end < made.length && made[end].look.list === list) end++;
        if (list && list !== "none")
          makeList(
            list,
            made.slice(i, end).map(({ paragraph, look }) => ({
              paragraph,
              level: look.level,
            })),
          );
        i = end;
      }
      return `Added ${made.length === 1 ? "a paragraph" : `${made.length} paragraphs`}.`;
    },
  },

  rewrite: {
    run: ({ paragraph: number, text }) => {
      const paragraph = paragraphAt(number);
      const [first, ...more] = String(text)
        .split("\n")
        .filter((line) => line.trim());
      const list = paragraph.GetNumbering();
      const known = numbers()[Number(number) - 1];
      known.words = rewriteWords(paragraph, first ?? "", known.words);
      const added = more.map((line) => newParagraph(line, {}, paragraph));
      if (added.length > 0) putIn(number, added);
      if (list) for (const line of added) line.SetNumbering(list);
      return `Rewrote "${withoutMarks(first ?? "").slice(0, 40)}".`;
    },
  },

  replaceText: {
    run: ({ find: words, replace, paragraphs }) => {
      const where = paragraphs
        ? numbersIn(paragraphs).flatMap((n) => paragraphsIn(blockAt(n)))
        : allParagraphs();
      let count = 0;
      for (const { paragraph, places } of find(words, where)) {
        for (const { from, to } of places.reverse())
          swapLetters(paragraph, { from, to, words: replace });
        count += places.length;
      }
      if (count === 0)
        return `Not found, so not replaced: "${words}". I looked ${
          paragraphs
            ? "in the paragraphs you named"
            : "in the text, tables, headers, footers, footnotes and text boxes"
        }.`;
      return `Replaced "${words}" ${times(count)}.`;
    },
  },

  delete: {
    run: ({ paragraphs }) => {
      const doc = Api.GetDocument();
      const blocks = numbersIn(paragraphs).map(blockAt);
      const isSuggested = doc.IsTrackRevisions();
      // A document has at least one paragraph.
      if (blocks.length >= blocksOf(doc).length && !isSuggested)
        doc.AddElement(doc.GetElementsCount(), Api.CreateParagraph());
      for (const block of blocks.reverse()) {
        if (!isTable(block) && (isSuggested || endsPart(block))) {
          block.GetRange()?.Delete();
          continue;
        }
        if (isTable(block) && isSuggested) {
          for (let r = block.GetRowsCount() - 1; r >= 0; r--)
            block.RemoveRow(block.GetRow(r).GetCell(0));
          continue;
        }
        block.Delete();
      }
      return `Deleted ${blocks.length === 1 ? "a paragraph" : `${blocks.length} paragraphs`}.`;
    },
  },

  format: {
    run: ({ paragraphs, words, look }) => {
      const { style, ...rest } = look;
      if (!paragraphs && !words)
        throw new Error('A format step needs "paragraphs", "words" or both');
      const chosen = paragraphs
        ? numbersIn(paragraphs).flatMap((n) => paragraphsIn(blockAt(n)))
        : allParagraphs();
      if (words) {
        let count = 0;
        for (const { paragraph, places } of find(withoutMarks(words), chosen)) {
          for (const { from, to } of places.reverse())
            dressLetters(lettersOf(paragraph).slice(from, to), rest);
          count += places.length;
        }
        return count === 0
          ? `Not found, so not changed: "${words}".`
          : `Changed how "${words}" looks, ${times(count)}.`;
      }
      const wanted = style === undefined ? null : styleOf(style);
      for (const paragraph of chosen) {
        if (wanted) paragraph.SetStyle(wanted);
        dressParagraph(paragraph, rest);
        dressLetters(lettersOf(paragraph), rest);
      }
      return `Changed how ${chosen.length === 1 ? "a paragraph looks" : `${chosen.length} paragraphs look`}.`;
    },
  },

  changeStyle: {
    run: ({ style, look }) => {
      const wanted = styleOf(style);
      dressPr(wanted.GetTextPr(), look);
      dressParagraph(wanted.GetParaPr(), look);
      return `Changed the style ${wanted.GetName()}.`;
    },
  },

  makeList: {
    run: ({ paragraphs, kind, levels = [] }) => {
      const points = numbersIn(paragraphs).map((number, i) => ({
        paragraph: paragraphAt(number),
        level: levels[i],
      }));
      makeList(kind, points);
      return kind === "none"
        ? "Took the list away."
        : `Made a list of ${points.length} points.`;
    },
  },
};
