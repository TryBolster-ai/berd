import { blocksOf, putIn } from "./blocks.js";
import { rangeWith } from "./finding.js";
import { hasContents, keepCursor } from "./inside.js";
import { addPieces } from "./letters.js";
import { dressParagraph, dressWords } from "./look.js";
import { readMarks } from "./marks.js";

/* Steps for the pages: their size, what stands above and below, contents and footnotes.

   There is none for comments. People comment in HQ's panel and cannot change the comments
   that are in the file itself, so nobody could answer or remove one that an agent put
   there. */

/** @returns [width, height] in centimetres, upright */
export function paperOf(size) {
  const papers = {
    a3: [29.7, 42],
    a4: [21, 29.7],
    a5: [14.8, 21],
    letter: [21.59, 27.94],
    legal: [21.59, 35.56],
    tabloid: [27.94, 43.18],
  };
  const paper =
    papers[
      String(size)
        .toLowerCase()
        .replace(/^us\s+/, "")
    ];
  if (!paper)
    throw new Error(`"${size}" is not A3, A4, A5, Letter, Legal or Tabloid`);
  return paper;
}

export function twipsOf(cm) {
  return Math.round(cm * 567);
}

/** Margins that meet leave lines of one letter, and the editor does not mind. */
export function checkRoom(part) {
  const across =
    part.GetPageWidth() - part.GetPageMarginLeft() - part.GetPageMarginRight();
  const down =
    part.GetPageHeight() - part.GetPageMarginTop() - part.GetPageMarginBottom();
  if (Math.min(across, down) < twipsOf(2))
    throw new Error("With these margins there is no room for text on the page");
}

/** Writes above or below all pages. {page} and {pages} become numbers that count. */
export function writeEdge(which, text, look = {}) {
  for (const part of Api.GetDocument().GetSections()) {
    const content = part[`Get${which}`]("default", text !== "");
    if (!content) continue;
    const [first, ...rest] = blocksOf(content);
    for (const block of rest.reverse()) block.Delete();
    first.RemoveAllElements();
    for (const [i, line] of String(text).split("\n").entries()) {
      const paragraph = i === 0 ? first : Api.CreateParagraph();
      if (i > 0) content.Push(paragraph);
      for (const piece of line.split(/(\{pages?\})/)) {
        if (piece === "{page}") dressWords(paragraph.AddPageNumber(), look);
        else if (piece === "{pages}")
          dressWords(paragraph.AddPagesCount(), look);
        else if (piece) addPieces(paragraph, readMarks(piece), look);
      }
      dressParagraph(paragraph, look);
    }
  }
}

export const PAGES = {
  setPage: {
    run: ({ size, landscape, margins, columns }) => {
      for (const part of Api.GetDocument().GetSections()) {
        if (size !== undefined || landscape !== undefined) {
          const now = [part.GetPageWidth(), part.GetPageHeight()];
          const paper = size ? paperOf(size).map(twipsOf) : now;
          const lies = landscape ?? now[0] > now[1];
          const [short, long] = [...paper].sort((a, b) => a - b);
          if (lies) part.SetPageSize(long, short, false);
          else part.SetPageSize(short, long, true);
        }
        if (margins) {
          const side = (name) =>
            margins[name] === undefined
              ? part[`GetPageMargin${name[0].toUpperCase()}${name.slice(1)}`]()
              : twipsOf(margins[name]);
          part.SetPageMargins(
            side("left"),
            side("top"),
            side("right"),
            side("bottom"),
          );
        }
        checkRoom(part);
        if (columns !== undefined) part.SetEqualColumns(columns, twipsOf(1.25));
      }
      return "Changed the pages.";
    },
  },

  setHeader: {
    run: ({ text, look }) => {
      writeEdge("Header", text, look);
      return text ? "Wrote the header." : "Emptied the header.";
    },
  },
  setFooter: {
    run: ({ text, look }) => {
      writeEdge("Footer", text, look);
      return text ? "Wrote the footer." : "Emptied the footer.";
    },
  },

  addContents: {
    run: ({ after, levels = 3 }) => {
      const doc = Api.GetDocument();
      if (hasContents()) {
        doc.UpdateAllTOC();
        return "There is a table of contents already, and it is up to date now.";
      }
      const place = Api.CreateParagraph();
      putIn(after, [place]);
      keepCursor(() => {
        place.Select();
        doc.AddTableOfContents({
          BuildFrom: { OutlineLvls: levels },
          // Not one of the editor's own looks, which change styles of the document.
          TocStyle: "current",
        });
      });
      // The contents went in front of it.
      if (blocksOf(doc).length > 1 && !place.GetText().trim()) place.Delete();
      return "Added a table of contents.";
    },
  },
  updateContents: {
    run: () => {
      if (!hasContents()) return "The document has no table of contents.";
      Api.GetDocument().UpdateAllTOC();
      return "Brought the table of contents up to date.";
    },
  },

  addFootnote: {
    run: ({ words, paragraph, text }) => {
      const range = rangeWith(words, paragraph);
      keepCursor(() => {
        range.Select();
        const note = Api.GetDocument().AddFootnote();
        if (!note) throw new Error("A footnote cannot stand there");
        const [line] = blocksOf(note);
        addPieces(line, readMarks(text));
      });
      return `Added a footnote to "${words}".`;
    },
  },

  settleSuggestions: {
    run: ({ accept }) => {
      const doc = Api.GetDocument();
      if (accept) doc.AcceptAllRevisionChanges();
      else doc.RejectAllRevisionChanges();
      return `${accept ? "Accepted" : "Rejected"} all suggested changes.`;
    },
  },
};
