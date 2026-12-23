/* What is wrong with a step for slides, as far as one can tell without the deck. The model
   hears it and tries again. What only shows in the open deck, such as a layout that is not
   there, ends in front of the person instead, so as much as possible is caught here.

   Every check gets a step whose fields have the right types, and returns what is wrong in
   words, or null. */

export const CHARTS = [
  "column",
  "bar",
  "line",
  "area",
  "pie",
  "doughnut",
  "stacked column",
  "stacked bar",
];
export const SHAPES = [
  "text",
  "rectangle",
  "rounded rectangle",
  "ellipse",
  "triangle",
  "diamond",
  "arrow",
  "down arrow",
  "chevron",
  "star",
  "speech bubble",
  "line",
];
const COLOR =
  /^(accent[1-6]|text2?|background2?|#?[0-9a-f]{3}|#?[0-9a-f]{6})$/i;
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
/** What a theme has colours for. */
const THEME = /^(accent[1-6]|text2?|background2?)$/;
/** Words that stand for no colour of their own, by the field that takes them. */
const WITHOUT = { fill: "none", line: "none" };
const ALIGNS = ["left", "center", "right"];
/** Of letters, in points. PowerPoint can have these too. */
const [SMALLEST, LARGEST] = [6, 400];

/** Text is one string or a list of lines. Anything else would stand on the slide the way
    a program writes it. */
const isWords = (value) => ["string", "number"].includes(typeof value);
const isRow = (row) => Array.isArray(row) && row.every(isWords);
const isText = (value) => isWords(value) || isRow(value);

const oneOf = (field, list) => (step) =>
  step[field] === undefined || list.includes(step[field])
    ? null
    : `"${field}" should be ${list.slice(0, -1).join(", ")} or ${list.at(-1)}`;

/** @param checks in turn, until one finds something */
const all =
  (...checks) =>
  (step) => {
    for (const check of checks) {
      const wrong = check(step);
      if (wrong) return wrong;
    }
    return null;
  };

const checkColors = (step) => {
  const wrong = ["color", "fill", "line"].find(
    (field) =>
      step[field] !== undefined &&
      step[field] !== WITHOUT[field] &&
      !COLOR.test(step[field].trim()),
  );
  return wrong
    ? `"${wrong}" should be accent1 to accent6, text, background, text2, background2, or one like "#1f6feb"`
    : null;
};
const checkLetters = ({ text = "", size = SMALLEST }) => {
  if (!isText(text)) return '"text" should be text or a list of lines';
  return size >= SMALLEST && size <= LARGEST
    ? null
    : `"size" is from ${SMALLEST} to ${LARGEST} points`;
};
/** Pixels in the place of percent put things where nobody finds them.
    @param needed whether all four numbers have to be there */
const checkPlace =
  (needed) =>
  ({ at }) => {
    if (at === undefined || typeof at === "string") return null;
    const sides = ["x", "y", "w", "h"];
    const isRight = (side) =>
      Number.isFinite(at[side]) || (!needed && at[side] === undefined);
    if (!sides.every(isRight))
      return '"at" needs numbers, as in {"x": 6, "y": 25, "w": 40, "h": 60}';
    const { x = 0, y = 0, w = 0, h = 0 } = at;
    return x >= 100 || y >= 100 || x + w < 0 || y + h < 0
      ? '"at" is not on the slide. It is in percent of the slide, from 0 to 100'
      : null;
  };

export const checkText = all(checkLetters, checkColors);
export const checkShape = all(
  oneOf("kind", SHAPES),
  oneOf("align", ALIGNS),
  oneOf("layer", ["front", "back"]),
  checkPlace(true),
  checkText,
);
export const checkShapeChange = all(
  oneOf("align", ALIGNS),
  oneOf("layer", ["front", "back"]),
  checkPlace(false),
  checkText,
);
export const checkPicture = checkPlace(true);
export const checkBackground = (step) =>
  checkFilled("slides")(step) ??
  (step.color === "layout" ? null : checkColors(step));
export const checkLineUp = all(
  checkFilled("shapes"),
  oneOf("to", [...ALIGNS, "top", "middle", "bottom", "across", "down"]),
);

export const checkTable = all(
  ({ rows }) =>
    rows.length > 0 && rows.every(isRow) && rows.some((row) => row.length > 0)
      ? null
      : '"rows" should be a list of rows, each a list of texts',
  checkPlace(true),
);

export const checkChart = all(
  oneOf("kind", CHARTS),
  ({ categories, series }) => {
    if (categories.length === 0 || series.length === 0)
      return "A chart needs categories and at least one series";
    const isRight = (one) =>
      Array.isArray(one?.values) &&
      one.values.length === categories.length &&
      one.values.every(Number.isFinite);
    return series.every(isRight)
      ? null
      : 'Each series needs "values" with one number for every category';
  },
  checkPlace(true),
);

export const checkTexts = ({ texts = {} }) => {
  const [wrong] = Object.entries(texts).find(([, t]) => !isText(t)) ?? [];
  return wrong === undefined
    ? null
    : `"${wrong}" should be text or a list of lines. Leave it out if it stays empty`;
};

export const checkTheme = ({ colors = {}, titleFont, textFont }) => {
  const given = Object.entries(colors);
  if (given.length === 0 && !titleFont && !textFont)
    return "Say which colours or fonts to change";
  const wrong = given.find(
    ([name, color]) => !THEME.test(name) || !HEX.test(String(color)),
  );
  return wrong
    ? `"${wrong[0]}" should be accent1 to accent6, text, background, text2 or background2, each with a colour like "#0a7d4f"`
    : null;
};

/** A step about nothing would tell the person that something was done.
    @param names of the fields that need to say something */
export function checkFilled(...names) {
  return (step) => {
    const empty = names.find((name) => step[name]?.length === 0);
    return empty ? `"${empty}" is empty` : null;
  };
}
