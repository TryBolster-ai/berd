import { runsOf, writeText } from "./texts.js";
import { eachParagraph } from "./things.js";
import {
  drawAgain,
  fillOf,
  fitText,
  isEmptyPlace,
  isSame,
  openSlide,
} from "./inside.js";
import { partsOf, fillWith } from "./look.js";
import {
  deck,
  layoutAt,
  nameSlide,
  numberOf,
  placeAfter,
  placeTypeOf,
  slideAt,
  thingAt,
  thingsOn,
} from "./names.js";

/* Steps about slides as a whole and about the look of the deck, see slides.js. */

/** Puts text into the places of a slide.
    @param texts by the name of the place */
export function fillPlaces(where, texts) {
  for (const [name, text] of Object.entries(texts)) {
    const place = thingAt(where, name);
    if (!place.GetDocContent)
      throw new Error(`"${name}" on slide ${numberOf(where)} is not for text`);
    writeText(place.GetDocContent(), text);
    fitText(place);
  }
}

export function writeNotes(slide, text) {
  const content = slide.GetNotesPage()?.GetBodyShape()?.GetDocContent();
  if (!content) throw new Error("This slide cannot have notes");
  writeText(content, text);
}

export const WHOLE = {
  addSlide: {
    run: ({ layout, texts, notes, after, name }) => {
      const { added, touched } = deck();
      const show = Api.GetPresentation();
      const slide = Api.CreateSlide();
      slide.ApplyLayout(layoutAt(layout));
      const at = placeAfter(after);
      show.AddSlide(slide, at);
      added.push(slide);
      touched.add(slide);
      // Without a name of its own it still has one for the lines below.
      const own = name ?? `new ${added.length}`;
      nameSlide(slide, own);
      if (texts) fillPlaces(own, texts);
      if (notes) writeNotes(slide, notes);
      return `Added slide ${at + 1}.`;
    },
  },
  duplicateSlide: {
    run: ({ slide, after, name }) => {
      const copy = slideAt(slide).Duplicate(placeAfter(after ?? slide));
      nameSlide(copy, name);
      return `Duplicated slide ${numberOf(slide)}.`;
    },
  },
  deleteSlides: {
    run: ({ slides }) => {
      const gone = [...new Set(slides.map(slideAt))];
      if (gone.length >= Api.GetPresentation().GetSlidesCount())
        throw new Error("A deck needs at least one slide");
      const number = numberOf(slides[0]);
      for (const slide of gone) slide.Delete();
      return `Deleted ${gone.length === 1 ? `slide ${number}` : `${gone.length} slides`}.`;
    },
  },
  moveSlides: {
    run: ({ slides, after }) => {
      let previous = after === 0 ? null : slideAt(after);
      const moved = [...new Set(slides.map(slideAt))];
      const number = numberOf(slides[0]);
      for (const slide of moved) {
        // A slide leaves its place before it gets the new one.
        const from = slide.GetSlideIndex();
        const to = previous ? previous.GetSlideIndex() + 1 : 0;
        slide.MoveTo(from < to ? to - 1 : to);
        previous = slide;
      }
      return `Moved ${moved.length === 1 ? `slide ${number}` : `${moved.length} slides`}.`;
    },
  },
  setLayout: {
    run: ({ slides, layout }) => {
      for (const where of slides) {
        const slide = slideAt(where);
        slide.ApplyLayout(layoutAt(layout));
        // The places have other names now.
        deck().seen.delete(slide);
        deck().added.push(slide);
      }
      return `Changed the layout of ${slides.length === 1 ? `slide ${numberOf(slides[0])}` : `${slides.length} slides`}.`;
    },
  },
  setNotes: {
    run: ({ slide, text }) => {
      writeNotes(slideAt(slide), text);
      return `Changed the notes of slide ${numberOf(slide)}.`;
    },
  },
  setBackground: {
    run: ({ slides, color }) => {
      const all = slides ? slides.map(slideAt) : deck().shown;
      for (const slide of all)
        if (color === "layout") slide.FollowLayoutBackground();
        else {
          slide.SetBackground(fillWith(color));
          colorTextFor(slide, color);
        }
      return `Changed the background of ${all.length === 1 ? "a slide" : `${all.length} slides`}.`;
    },
  },
  setTheme: {
    run: ({ colors, titleFont, textFont }) => {
      // Where the editor keeps each one.
      const PLACES = {
        accent1: 0,
        accent2: 1,
        accent3: 2,
        accent4: 3,
        accent5: 4,
        accent6: 5,
        text: 6,
        text2: 7,
        background: 10,
        background2: 11,
      };
      for (const master of Api.GetPresentation().GetAllSlideMasters()) {
        const theme = master.GetTheme();
        if (colors) {
          const scheme = theme.GetColorScheme().Copy();
          for (const [name, color] of Object.entries(colors)) {
            if (PLACES[name] === undefined)
              throw new Error(
                `A theme has no colour "${name}". It has ${Object.keys(PLACES).join(", ")}`,
              );
            scheme.ChangeColor(
              PLACES[name],
              Api.CreateRGBColor(...partsOf(color)),
            );
          }
          theme.SetColorScheme(scheme);
        }
        if (titleFont || textFont) {
          const fonts = theme.GetFontScheme().Copy();
          fonts.SetFonts(titleFont, undefined, undefined, textFont);
          theme.SetFontScheme(fonts);
        }
      }
      drawAgain();
      return "Changed the look of the deck.";
    },
  },
};

/** Black words on a new dark background could not be read. What lies on a shape with a
    colour of its own stays as it is. */
export function colorTextFor(slide, background) {
  for (const { thing, group } of thingsOn(slide)) {
    if (group || !thing.GetDocContent || fillOf(thing)) continue;
    eachParagraph(thing, (paragraph) => {
      const look = lookOf({ color: readableOn(background) });
      runsOf(paragraph).forEach(look);
    });
  }
}

/** For the person and the agent: what is in the deck now and does not look right.
    @returns a line for each, also when several steps were about the same thing */
export function whatIsFull() {
  const said = [...deck().added, ...deck().touched].flatMap((slide) =>
    slide.GetSlideIndex() < 0
      ? []
      : thingsOn(slide).flatMap(({ name, thing }) => {
          const found = deck().full.findLast((one) => isSame(one.thing, thing));
          return found
            ? [
                `"${name}" on slide ${slide.GetSlideIndex() + 1} ${found.why}. Shorten it, or use more slides.`,
              ]
            : [];
        }),
  );
  return [...new Set(said)];
}

/** The person looks at the first slide that changed. */
export function openFirst() {
  const { touched } = deck();
  const there = [...touched].filter((slide) => slide.GetSlideIndex() >= 0);
  if (there.length > 0)
    openSlide(there.sort((a, b) => a.GetSlideIndex() - b.GetSlideIndex())[0]);
}

/** Takes out what still says "Click to add text" on slides that an agent made. For
    whoever opens the deck those look forgotten. A place for a picture stays: only the
    person knows which one. */
export function dropEmptyPlaces() {
  for (const slide of new Set(deck().added)) {
    if (slide.GetSlideIndex() < 0) continue;
    for (const thing of slide.GetAllDrawings())
      if (isEmptyPlace(thing) && placeTypeOf(thing) !== "picture")
        thing.Delete();
  }
}
