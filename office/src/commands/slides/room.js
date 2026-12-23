import { cropTo, isEmptyPlace, placeholderOf } from "./inside.js";
import { areaOf, boxOf, putAt } from "./look.js";
import { numberOf, placeTypeOf, slideAt, thingAt, thingsOn } from "./names.js";

/* Where something new goes on a slide: into a place that the layout has for it, where
   the agent says, or where there is room. */

/** The place that a layout has for a chart, a table or a picture: one that is made for it,
    or else the largest. */
export function freePlace(slide, isPicture) {
  const size = (thing) => thing.GetWidth() * thing.GetHeight();
  const isMadeFor = (thing) => isPicture && placeTypeOf(thing) === "picture";
  return thingsOn(slide)
    .map(({ thing }) => thing)
    .filter(
      (thing) =>
        isEmptyPlace(thing) &&
        !isHeading(thing) &&
        placeTypeOf(thing) !== "footer" &&
        (isPicture || placeTypeOf(thing) !== "picture"),
    )
    .sort((a, b) => isMadeFor(b) - isMadeFor(a) || size(b) - size(a))[0];
}

/** Also a subtitle. */
export function isHeading(thing) {
  return /title/i.test(placeTypeOf(thing));
}

/** Puts a chart, a table or a picture on a slide.
    @param at the name of an empty place, {x, y, w, h} in percent, or nothing
    @param make gets the size and returns the thing
    @param natural the thing's own size, when it may not be squeezed */
export function putOn(where, at, make, natural) {
  const slide = slideAt(where);
  const place =
    typeof at === "string"
      ? thingAt(where, at)
      : at
        ? null
        : freePlace(slide, Boolean(natural));
  if (typeof at === "string" && !isEmptyPlace(place))
    throw new Error(
      `"${at}" on slide ${numberOf(where)} is not an empty place. Say where in percent, or leave it out`,
    );
  const box = place ? boxOf(place) : at ? areaOf(at) : roomOn(slide, where);
  const isPicturePlace = Boolean(place) && placeTypeOf(place) === "picture";
  const area = natural && !isPicturePlace ? fitInto(box, natural) : box;
  const thing = make(area);
  const layoutPlace = place ? placeholderOf(place) : null;
  place?.Delete();
  slide.AddObject(thing);
  // It stands in for the place, so another layout moves it as well.
  if (layoutPlace) thing.SetPlaceholder(layoutPlace);
  putAt(thing, area);
  if (natural && isPicturePlace) cropTo(thing, natural, area);
  return thing;
}

/** As large as it can be without being squeezed, in the middle. */
export function fitInto(box, natural) {
  const scale = Math.min(
    box.width / natural.width,
    box.height / natural.height,
  );
  const width = Math.round(natural.width * scale);
  const height = Math.round(natural.height * scale);
  return {
    x: box.x + Math.round((box.width - width) / 2),
    y: box.y + Math.round((box.height - height) / 2),
    width,
    height,
  };
}

/** The largest part of the slide where nothing is. A text as wide as the slide first
    moves to the left half, the way a person would do it. */
export function roomOn(slide, where) {
  const show = Api.GetPresentation();
  const things = thingsOn(slide)
    .filter(({ group }) => !group)
    .map(({ thing }) => thing)
    .filter((thing) => !isEmptyPlace(thing));
  const isWide = (thing) => thing.GetWidth() > show.GetWidth() * 0.6;
  const others = things.filter((thing) => !isHeading(thing));
  if (others.length === 1 && others[0].GetDocContent && isWide(others[0])) {
    const box = boxOf(others[0]);
    const gap = show.GetWidth() * 0.04;
    const half = Math.round((box.width - gap) / 2);
    putAt(others[0], { ...box, width: half });
    return { ...box, x: box.x + box.width - half, width: half };
  }
  const largest = largestGap(things.map(boxOf), show, edgeOf(things, show));
  const LEAST = 0.12;
  if (
    largest.width * largest.height <
    show.GetWidth() * show.GetHeight() * LEAST
  )
    throw new Error(
      `There is no room on slide ${numberOf(where)}. Say where it goes, or use a new slide`,
    );
  return largest;
}

/** How far from the edge the deck keeps its text. */
export function edgeOf(things, show) {
  const USUAL = 0.056;
  const title = things.find(isHeading);
  const usual = show.GetWidth() * USUAL;
  return title
    ? Math.min(Math.max(title.GetPosX(), usual / 2), usual * 2)
    : usual;
}

export function largestGap(boxes, show, edge) {
  const STEPS = 32;
  const across = (show.GetWidth() - 2 * edge) / STEPS;
  const down = (show.GetHeight() - 2 * edge) / STEPS;
  const gap = show.GetWidth() / 60;
  const isTaken = (column, row) => {
    const [left, top] = [edge + column * across, edge + row * down];
    return boxes.some(
      (box) =>
        left < box.x + box.width + gap &&
        left + across > box.x - gap &&
        top < box.y + box.height + gap &&
        top + down > box.y - gap,
    );
  };
  let best = { width: 0, height: 0 };
  // For every row, how many free cells stand above each other up to there.
  const free = Array(STEPS).fill(0);
  for (let row = 0; row < STEPS; row++) {
    for (let column = 0; column < STEPS; column++)
      free[column] = isTaken(column, row) ? 0 : free[column] + 1;
    for (let from = 0; from < STEPS; from++) {
      let rows = STEPS;
      for (let to = from; to < STEPS && free[to] > 0; to++) {
        rows = Math.min(rows, free[to]);
        const width = (to - from + 1) * across;
        const height = rows * down;
        if (width * height > best.width * best.height)
          best = {
            x: edge + from * across,
            y: edge + (row + 1) * down - height,
            width,
            height,
          };
      }
    }
  }
  return Object.fromEntries(
    Object.entries(best).map(([name, n]) => [name, Math.round(n)]),
  );
}
