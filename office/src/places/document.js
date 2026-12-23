import { nameOf } from "./names.js";
import {
  findParagraph,
  findWords,
  placeOfParagraph,
  placeOfWords,
} from "./words.js";

/* Places in a document, see watch.js. The functions in SCRIPTS run inside the editor,
   like those in commands/, and can use nothing else from here. */

/** A comment without a selection is about the picture that was clicked, or the paragraph
    with the cursor. */
const SCRIPTS = {
  /** Where the words are by paragraph, because around a table the editor gives more than
      was asked for. */
  selected: ({ longest }) => {
    const doc = Api.GetDocument();
    const without = { Numbering: false };
    const all = doc.GetAllParagraphs();
    const indexOf = (paragraph) => {
      const id = paragraph?.GetInternalId();
      return all.findIndex((one) => one.GetInternalId() === id);
    };
    const paragraphs = all.map((one) => one.GetText(without));
    const range = doc.GetRangeBySelect();
    const text = range?.GetText(without) ?? "";
    const isSelected = Boolean(text.trim());
    const here = doc.GetCurrentParagraph();
    const isEmpty = !isSelected && !here?.GetText(without).trim();
    // Beside a picture that has a line for itself, it is about the picture as well.
    const [drawing] = [
      ...doc.GetSelectedDrawings(),
      ...((isEmpty && here?.GetAllDrawingObjects()) || []),
    ];
    if (drawing)
      return {
        drawing: { type: drawing.GetClassType(), name: drawing.GetName() },
        paragraph: indexOf(drawing.GetParentParagraph()),
        paragraphs,
      };
    if (isSelected) {
      const first = range.GetParagraph(0);
      return {
        isSelected,
        text: text.slice(0, longest),
        paragraph: indexOf(first),
        into: range.GetStartPos() - first.GetRange().GetStartPos(),
        paragraphs,
      };
    }
    // On an empty line it is about the one above.
    let paragraph = indexOf(here);
    while (paragraph > 0 && !paragraphs[paragraph].trim()) paragraph--;
    const said = paragraphs[paragraph] ?? "";
    if (!said.trim()) return null;
    return { isSelected, text: said, paragraph, into: 0, paragraphs };
  },
  paragraphs: () =>
    Api.GetDocument()
      .GetAllParagraphs()
      .map((paragraph) => paragraph.GetText({ Numbering: false })),
  select: (first) => {
    const all = Api.GetDocument().GetAllParagraphs();
    const rangeOf = ({ paragraph, nth, words }) =>
      (words && all[paragraph].Search(words, true)[nth]) ||
      all[paragraph].GetRange();
    const from = rangeOf(first);
    const range = first.last ? from.ExpandTo(rangeOf(first.last)) : from;
    (range ?? from).Select();
  },
  drawings: () => {
    const doc = Api.GetDocument();
    const ids = doc.GetAllParagraphs().map((one) => one.GetInternalId());
    return doc.GetAllDrawingObjects().map((drawing) => ({
      type: drawing.GetClassType(),
      name: drawing.GetName(),
      paragraph: ids.indexOf(drawing.GetParentParagraph()?.GetInternalId()),
    }));
  },
  selectDrawing: ({ nth }) => {
    Api.GetDocument().GetAllDrawingObjects()[nth].Select();
  },
};

export function selected(engine, { longest }) {
  const now = engine.read(SCRIPTS.selected, { longest });
  if (!now) return null;
  const { paragraphs, paragraph, drawing } = now;
  if (drawing) {
    const name = nameOf(drawing.type);
    const place = { drawing, ...placeOfParagraph(paragraphs, paragraph) };
    return { text: name, about: name, place };
  }
  const { isSelected, text, into } = now;
  return {
    text: isSelected ? text : "",
    about: text.trim(),
    place: placeOfWords(paragraphs, { words: text, paragraph, into }),
  };
}

/** @returns whether it is still there. When the words were deleted, it goes to the
    paragraph they were in. */
export function goTo(engine, place) {
  const paragraphs = engine.read(SCRIPTS.paragraphs);
  if (place.drawing) return goToDrawing(engine, paragraphs, place);
  const found = findWords(paragraphs, place);
  if (!found) return false;
  engine.read(SCRIPTS.select, found);
  engine.endSearch();
  return Boolean(found.words);
}

/** A picture says nothing itself, so it is the one with the same words around it. */
function goToDrawing(engine, paragraphs, place) {
  const all = engine.read(SCRIPTS.drawings);
  const isSame = ({ type }) => type === place.drawing.type;
  const paragraph = findParagraph(
    paragraphs,
    all.filter(isSame).map((one) => one.paragraph),
    place,
  );
  const inIt = (one) => isSame(one) && one.paragraph === paragraph;
  const named = (one) => inIt(one) && one.name === place.drawing.name;
  const nth = all.some(named) ? all.findIndex(named) : all.findIndex(inIt);
  if (nth < 0) return false;
  engine.read(SCRIPTS.selectDrawing, { nth });
  return true;
}
