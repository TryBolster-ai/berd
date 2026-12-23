import { nameOf } from "./names.js";
import { findWords, placeOfWords, plain } from "./words.js";

/* Places in slides, see watch.js. A place is the slide and the shape on it, with what
   both say, so that it is found when slides were moved or put in between, and the words
   when some of them were selected. The functions in SCRIPTS run inside the editor, like
   those in commands/, and can use nothing else from here. */

const LONGEST_WORDS = 200;

const SCRIPTS = {
  /** What every shape on every slide says. `ids` are of the shapes that are selected. */
  slides: ({ ids }) =>
    Api.GetPresentation()
      .GetAllSlides()
      .map((slide) =>
        slide.GetAllDrawings().map((drawing) => {
          const content = drawing.GetDocContent?.() ?? drawing.GetContent?.();
          const lines = [];
          for (let i = 0; i < (content?.GetElementsCount?.() ?? 0); i++)
            lines.push(content.GetElement(i).GetText?.() ?? "");
          return {
            type: drawing.GetClassType(),
            name: drawing.GetName?.() ?? "",
            lines,
            isSelected: ids.includes(drawing.GetInternalId?.()),
          };
        }),
      ),
  select: ({ slide, shape, found }) => {
    const where = Api.GetPresentation().GetSlideByIndex(slide);
    const drawing = where.GetAllDrawings()[shape];
    if (!drawing) return;
    const content = drawing.GetDocContent?.() ?? drawing.GetContent?.();
    const rangeOf = ({ paragraph, words, nth }) =>
      content?.GetElement(paragraph)?.Search(words, true)[nth];
    const words = found && rangeOf(found);
    const last = words && found.last && rangeOf(found.last);
    if (words) ((last && words.ExpandTo(last)) ?? words).Select();
    else drawing.Select();
  },
};

const saysOf = ({ lines }) => plain(lines.join(" "));
const slideSays = (slide) =>
  plain(slide.map(saysOf).join(" ")).slice(0, LONGEST_WORDS);

export function selected(engine, { longest }) {
  const ids = engine.selectedShapes();
  const words = ids.length ? engine.selectedText() : "";
  const { slide: number = 0 } = engine.slide();
  const slide = engine.read(SCRIPTS.slides, { ids })[number];
  if (!slide) return null;
  const nth = slide.findIndex((shape) => shape.isSelected);
  const shape = slide[nth];
  const place = { slide: number, says: slideSays(slide) };
  const on = `Slide ${number + 1}`;
  if (!shape) return { text: "", about: on, place };
  const text = saysOf(shape);
  const about = `${on}: ${words.trim() || text || nameOf(shape.type)}`;
  place.shape = { nth, name: shape.name, says: text.slice(0, LONGEST_WORDS) };
  if (words.trim()) {
    // Which of them, when the shape says the same twice, the editor does not tell.
    place.words = placeOfWords(shape.lines, {
      words,
      paragraph: 0,
      into: 0,
    });
  }
  return { text: words.trim() ? words.slice(0, longest) : about, about, place };
}

/** How much of what is known about the place fits, the most telling first. */
const likeness = (slide, i, place) => {
  const isThere = place.shape && findShape(slide, place.shape) >= 0;
  return (
    (place.says && slideSays(slide) === place.says ? 4 : 0) +
    (isThere ? 2 : 0) +
    (i === place.slide ? 1 : 0)
  );
};

/** By what it says, and one that says nothing by its name and its turn. */
function findShape(slide, { nth, name, says }) {
  const fits = (shape) =>
    says
      ? saysOf(shape).startsWith(says) || says.startsWith(saysOf(shape) || "\n")
      : !saysOf(shape) && shape.name === name;
  if (slide[nth] && fits(slide[nth])) return nth;
  const other = slide.findIndex(fits);
  // Somebody wrote something else in the same shape.
  return other < 0 && says && slide[nth]?.name === name ? nth : other;
}

/** @returns whether it is still there. When only the shape is gone, the slide is shown. */
export function goTo(engine, place) {
  const slides = engine.read(SCRIPTS.slides, { ids: [] });
  let slide = -1;
  let best = 0;
  for (const [i, one] of slides.entries()) {
    const like = likeness(one, i, place);
    if (like > best) [slide, best] = [i, like];
  }
  if (slide < 0) return false;
  const shape = place.shape ? findShape(slides[slide], place.shape) : -1;
  const found =
    shape >= 0 && place.words
      ? findWords(slides[slide][shape].lines, place.words)
      : null;
  engine.showSlide(slide);
  engine.read(SCRIPTS.select, { slide, shape, found });
  engine.endSearch();
  return !place.shape || shape >= 0;
}
