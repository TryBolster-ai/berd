import {
  childrenOf,
  idOf,
  isEmptyPlace,
  isSame,
  placeholderOf,
} from "./inside.js";

/* How agents name slides, what is on them, and layouts.

   Slides have the number that the agent was shown, whatever others or the steps before
   did with them. So an agent can delete slide 3 and still mean the same one by 4. A
   slide that it adds can get a name for the steps that follow. */

/** Called once before the first step.
    @param shown the ids of the slides that the agent saw, if it read the deck */
export function startWith(shown) {
  const slides = Api.GetPresentation().GetAllSlides();
  Object.assign(deck, {
    shown:
      shown?.map((id) => slides.find((slide) => idOf(slide) === id) ?? null) ??
      slides,
    /** Slides by the name that a step gave. */
    named: new Map(),
    /** Slides that the agent added, see `dropEmptyPlaces`. */
    added: [],
    /** Those that a step changed or added, see `openFirst`. */
    touched: new Set(),
    /** What was on a slide when a step first looked for something there. */
    seen: new Map(),
    /** What turned out too large for its place, as {thing, why}. See `whatIsFull`. */
    full: [],
  });
}

/** What the steps know of each other. */
export function deck() {
  return deck;
}

/** @param wanted a number, or the name that a step before gave */
export function slideAt(wanted) {
  const { shown, named } = deck();
  const slide = named.get(String(wanted)) ?? shown[Number(wanted) - 1];
  if (slide === undefined)
    throw new Error(
      `There is no slide ${wanted}. The deck has ${shown.length} slides`,
    );
  if (!slide || slide.GetSlideIndex() < 0)
    throw new Error(`Slide ${wanted} is not there any more`);
  deck().touched.add(slide);
  return slide;
}

/** The number of a slide for whoever reads what was done. A name that the agent gave it
    means nothing to them. */
export function numberOf(wanted) {
  const slide = deck().named.get(String(wanted));
  return slide ? slide.GetSlideIndex() + 1 : wanted;
}

/** For the steps that follow. */
export function nameSlide(slide, name) {
  if (name === undefined) return;
  const { named } = deck();
  if (named.has(String(name)) || Number(name))
    throw new Error(`"${name}" cannot be the name of a new slide`);
  named.set(String(name), slide);
}

/** Where a new slide goes: after this one, or at the end. 0 is the front. */
export function placeAfter(wanted) {
  if (wanted === undefined) return Api.GetPresentation().GetSlidesCount();
  return Number(wanted) === 0 ? 0 : slideAt(wanted).GetSlideIndex() + 1;
}

/** Puts a number behind names that are there twice. Every name is then one thing. */
export function onlyOnce(name, taken) {
  let unique = name;
  for (let i = 2; taken.has(unique.toLowerCase()); i++)
    unique = `${name} (${i})`;
  taken.add(unique.toLowerCase());
  return unique;
}

/** What a place of the layout is for: "title", "picture", "footer" and so on. Empty when
    the thing is in no such place. */
export function placeTypeOf(thing) {
  return placeholderOf(thing)?.GetType() ?? "";
}

/** Everything on a slide, with a name of its own. What is in a group comes after it. The
    number and the date at the bottom are left out: nobody writes those. So is a footer
    that says nothing.
    @returns [{name, thing, group}] `group` is the name of the one it is in */
export function thingsOn(slide) {
  const isUnseen = (thing) => {
    const type = placeTypeOf(thing);
    return (
      /^(date|sldNumber|header)$/.test(type) ||
      (type === "footer" && isEmptyPlace(thing))
    );
  };
  const taken = new Set();
  const things = [];
  const add = (drawings, group) => {
    for (const thing of drawings) {
      if (isUnseen(thing)) continue;
      const kind = thing.GetClassType();
      const name = onlyOnce(thing.GetName()?.trim() || kind, taken);
      things.push({ name, thing, group });
      if (kind === "group") add(childrenOf(thing), name);
    }
  };
  add(slide.GetAllDrawings(), null);
  return things;
}

/** What has this name on the slide. It keeps the name that the agent was shown, also when
    a step before took away another thing with the same one. */
export function thingAt(where, wanted) {
  const slide = slideAt(where);
  const { seen } = deck();
  if (!seen.has(slide)) seen.set(slide, thingsOn(slide));
  const is = ({ name }) => name.toLowerCase() === String(wanted).toLowerCase();
  const now = thingsOn(slide);
  const known = seen.get(slide).find(is) ?? now.find(is);
  const isThere = known && now.some(({ thing }) => isSame(thing, known.thing));
  if (!isThere)
    throw new Error(
      `There is no "${wanted}" on slide ${numberOf(where)}. It has ${now.map(({ name }) => `"${name}"`).join(", ") || "nothing"}`,
    );
  return known.thing;
}

/** Every layout of the deck by name. Decks put together from others have several sets. */
export function layoutsOf() {
  const taken = new Set();
  return Api.GetPresentation()
    .GetAllSlideMasters()
    .flatMap((master) => master.GetAllLayouts())
    .map((layout) => ({
      name: onlyOnce(layout.GetName()?.trim() || "Layout", taken),
      layout,
    }));
}

export function layoutAt(wanted) {
  const layouts = layoutsOf();
  const name = String(wanted).trim().toLowerCase();
  const found = layouts.find((l) => l.name.toLowerCase() === name);
  if (!found)
    throw new Error(
      `There is no layout "${wanted}". The deck has ${layouts.map((l) => `"${l.name}"`).join(", ")}`,
    );
  return found.layout;
}
