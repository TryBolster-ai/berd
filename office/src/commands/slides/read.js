import {
  descriptionOf,
  fillOf,
  idOf,
  isSame,
  isEmptyPlace,
  placeholderOf,
  numbersOf,
  rowsOf,
  textSizeOf,
} from "./inside.js";
import { percentOf, themeColors } from "./look.js";
import { layoutsOf, placeTypeOf, thingsOn } from "./names.js";
import { linesOf } from "./texts.js";

/* What a deck says and how it is made up, for an agent. Everything has the name that the
   steps take, and text has the form that they write. */

/** @returns {{text, shown}} `shown` is for `startWith` in names.js */
export function readDeck() {
  const show = Api.GetPresentation();
  const slides = show.GetAllSlides();
  const layouts = layoutsOf();
  const theme = show.GetMaster(0).GetTheme();
  const { majorFont, minorFont } = JSON.parse(theme.GetFontScheme().ToJSON());
  const nameOfLayout = (slide) => {
    const id = slide.GetLayout()?.Layout;
    return layouts.find(({ layout }) => layout.Layout === id)?.name ?? "";
  };
  const said = [
    `A deck of ${slides.length} slides, ${inches(show.GetWidth())} by ${inches(show.GetHeight())} inches. Slide ${show.GetCurSlideIndex() + 1} is on their screen.${selectedInWords(slides)}`,
    `Fonts: ${majorFont.latin} for titles, ${minorFont.latin} for text. Colours: ${Object.entries(
      themeColors(),
    )
      .map(([name, color]) => `${name} ${color}`)
      .join(", ")}.`,
    `Layouts, with their places: ${layouts.map(layoutInWords).join("; ")}.`,
    `Below, "at" is where something is, in percent of the slide: from the left, from the top, wide x high.`,
  ];
  slides.forEach((slide, i) => {
    const isSkipped = slide.GetVisible?.() === false;
    said.push(
      "",
      `## Slide ${i + 1}, layout "${nameOfLayout(slide)}"${isSkipped ? ", skipped when presenting" : ""}`,
      ...thingsOn(slide).flatMap(thingInWords),
    );
    const notes = linesOf(
      slide.GetNotesPage()?.GetBodyShape()?.GetDocContent(),
    );
    if (notes.length > 0) said.push("Speaker notes:", ...indented(notes));
  });
  return { text: said.join("\n"), shown: slides.map(idOf) };
}

/** What the person has selected, by the names below. */
export function selectedInWords(slides) {
  const chosen = Api.GetSelection();
  const type = chosen.GetType();
  if (type === "slides") {
    const numbers = chosen
      .GetSlides()
      .map((slide) => slide.GetSlideIndex() + 1);
    return numbers.length > 1
      ? ` They have slides ${numbers.join(", ")} selected.`
      : "";
  }
  const current = slides[Api.GetPresentation().GetCurSlideIndex()];
  if (!current) return "";
  const shapes = chosen.GetShapes();
  const names = thingsOn(current)
    .filter(({ thing }) => shapes.some((shape) => isSame(shape, thing)))
    .map(({ name }) => `"${name}"`);
  return names.length > 0
    ? ` They have ${names.join(", ")} on it selected.`
    : "";
}

export function inches(emu) {
  return Math.round((emu / 914_400) * 10) / 10;
}

export function indented(lines) {
  return lines.map((line) => `    ${line}`);
}

export function layoutInWords({ name, layout }) {
  const places = thingsOn(layout)
    .filter(({ thing }) => /^(?!footer)./.test(placeTypeOf(thing)))
    .map((place) => `"${place.name}"`);
  return `"${name}" (${places.join(", ") || "no places"})`;
}

/** One line about what it is, and what it says below. */
export function thingInWords({ name, thing, group }) {
  const { x, y, w, h } = percentOf(thing);
  const kind = thing.GetClassType();
  const about = [
    kindOf(kind, thing),
    // Places in a group count from the group.
    group ? `in "${group}"` : `at ${x},${y} ${w}x${h}`,
  ];
  const lines = [];
  if (kind === "shape") {
    const content = thing.GetDocContent();
    const fill = fillOf(thing);
    if (fill && !placeholderOf(thing)) about.push(`fill ${fill}`);
    lines.push(...linesOf(content));
    if (lines.length > 0) about.push(`${textSizeOf(content.GetElement(0))} pt`);
    else if (isEmptyPlace(thing)) about.push("empty");
  } else if (kind === "table") lines.push(...tableInWords(thing));
  else if (kind === "chart") lines.push(...chartInWords(thing));
  else if (kind === "image" && descriptionOf(thing))
    about.push(`shows: ${descriptionOf(thing)}`);
  return [`- "${name}": ${about.join(", ")}`, ...indented(lines)];
}

export function kindOf(kind, thing) {
  if (kind === "shape") {
    if (placeholderOf(thing)) return "place";
    return "shape";
  }
  return { image: "picture", smartArt: "diagram" }[kind] ?? kind;
}

export function tableInWords(table) {
  return rowsOf(table).map((row) => {
    const cells = [];
    for (let c = 0; c < row.GetCellsCount(); c++)
      cells.push(linesOf(row.GetCell(c).GetContent()).join("<br>"));
    return `| ${cells.join(" | ")} |`;
  });
}

export function chartInWords(chart) {
  const series = numbersOf(chart);
  return [
    ...(series[0]?.categories.length
      ? [`categories: ${series[0].categories.join(", ")}`]
      : []),
    ...series.map(
      ({ name, values }) => `${name || "series"}: ${values.join(", ")}`,
    ),
  ];
}
