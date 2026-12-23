import { levelOf, markerOf, numberLine, setLevel, startOf } from "./inside.js";

/* Text on slides, the way agents write it: a line for each paragraph, "- " or "1. " in
   front of it when it is in a list, two spaces for every level further in, and **bold**.
   Reading gives the same form as writing takes, so an agent can change one line and leave
   the others as they were. */

/** @returns the lines of a text box, a place on a slide or a cell */
export function linesOf(content) {
  const lines = [];
  /** The last number of the list on each level. */
  const numbers = [];
  for (let i = 0; i < (content?.GetElementsCount() ?? 0); i++) {
    const paragraph = content.GetElement(i);
    if (paragraph.GetClassType() !== "paragraph") continue;
    const words = wordsOf(paragraph);
    if (!words) continue;
    const level = levelOf(paragraph);
    const marker = markerOf(paragraph);
    numbers.length = Math.min(numbers.length, level + 1);
    numbers[level] = isNumbered(marker)
      ? (numbers[level] ?? startOf(paragraph) - 1) + 1
      : undefined;
    lines.push(
      `${"  ".repeat(level)}${numbers[level] ? `${numbers[level]}. ` : marker}${words}`,
    );
  }
  return lines;
}

export function isNumbered(marker) {
  return /^\d/.test(marker);
}

/** Bold is only worth a word where it stands out from the rest of its line. */
export function wordsOf(paragraph) {
  const runs = runsOf(paragraph);
  const isMixed =
    runs.some((run) => run.GetBold()) && runs.some((run) => !run.GetBold());
  return runs
    .map((run) => {
      const text = run.GetText().replace(/\r\n?|\v/g, "<br>");
      return isMixed && run.GetBold() && text.trim()
        ? text.replace(/^(\s*)(.*?)(\s*)$/, "$1**$2**$3")
        : text;
    })
    .join("")
    .replaceAll("****", "")
    .trim();
}

/** The pieces of a line. A piece ends where the look of the letters changes. */
export function runsOf(paragraph) {
  const runs = [];
  for (let i = 0; i < paragraph.GetElementsCount(); i++) {
    const piece = paragraph.GetElement(i);
    if (piece.GetClassType?.() === "run" && piece.GetText()) runs.push(piece);
  }
  return runs;
}

/** Puts new text in the place of what is there. A new line looks like the old one that
    was on the same level, so a deck with a look of its own keeps it.
    @param text a string with a line for each paragraph, or a list of them
    @param change what else to do with every piece, see `lookOf` in look.js */
export function writeText(content, text, change = () => {}) {
  const old = [];
  for (let i = 0; i < content.GetElementsCount(); i++)
    if (content.GetElement(i).GetClassType() === "paragraph")
      old.push(content.GetElement(i));
  const samples = old.map((paragraph) => ({
    paragraph,
    level: levelOf(paragraph),
    marker: markerOf(paragraph),
    run: runsOf(paragraph).sort(
      (a, b) => b.GetText().length - a.GetText().length,
    )[0],
  }));
  const paragraphs = linesIn(text).map((line) => {
    const sample = sampleFor(samples, line);
    const paragraph = sample.paragraph.Copy();
    paragraph.RemoveAllElements();
    if (levelOf(paragraph) !== line.level) setLevel(paragraph, line.level);
    addWords(paragraph, line.words, sample.run, change);
    return { paragraph, line };
  });
  // The new ones go in first, because a text cannot be without any.
  const before = content.GetElementsCount();
  for (const { paragraph } of paragraphs) content.Push(paragraph);
  for (let i = 0; i < before; i++) content.RemoveElement(0);
  // Only now, in its place, can a line say whether the layout gives it a bullet.
  for (const { paragraph, line } of paragraphs)
    if (
      markerOf(paragraph) !== line.marker ||
      (line.start && startOf(paragraph) !== line.start)
    )
      mark(paragraph, line);
}

/** The old line that a new one is to look like. */
export function sampleFor(samples, { level, marker }) {
  const near = (sample) =>
    Math.abs(sample.level - level) +
    (sample.marker === marker ? 0 : 1 / 2) +
    (sample.run ? 0 : 1 / 4);
  return [...samples].sort((a, b) => near(a) - near(b))[0];
}

/** @returns [{level, marker, start, words}]. `start` is what the numbers of the list
    begin with: a slide with three columns can have one step in each. */
export function linesIn(text) {
  const LEVELS = 9;
  const starts = [];
  const lines = (Array.isArray(text) ? text : String(text).split("\n"))
    .map(String)
    .filter((line) => line.trim())
    .map((line) => {
      const [, space, sign = "", words] =
        /^([ \t]*)(?:([-*•]|\d+[.)])\s+)?(.*)$/.exec(line);
      const level = Math.min(
        LEVELS - 1,
        Math.floor(space.replaceAll("\t", "  ").length / 2),
      );
      starts.length = Math.min(starts.length, level + 1);
      starts[level] = isNumbered(sign)
        ? (starts[level] ?? Number.parseInt(sign, 10))
        : undefined;
      return {
        level,
        marker: sign && (starts[level] === undefined ? "- " : "1. "),
        start: starts[level],
        words: words.trim(),
      };
    });
  return lines.length > 0 ? lines : [{ level: 0, marker: "", words: "" }];
}

export function addWords(paragraph, words, sample, change) {
  const pieces = words.split(/(\*\*.+?\*\*)/).filter(Boolean);
  const isMixed = pieces.some((piece) => /^\*\*.+\*\*$/.test(piece));
  for (const piece of pieces) {
    const run = sample ? sample.Copy() : Api.CreateRun();
    run.ClearContent();
    const isBold = /^\*\*.+\*\*$/.test(piece);
    (isBold ? piece.slice(2, -2) : piece)
      .split(/<br\s*\/?>/)
      .forEach((part, i) => {
        if (i) run.AddLineBreak();
        run.AddText(part);
      });
    if (isMixed) run.SetBold(isBold);
    change(run);
    paragraph.AddElement(run);
  }
}

/** Makes a line one of a list, or takes it out of one. */
export function mark(paragraph, { marker, start }) {
  /** 8 mm, in the twentieths of a point that text is measured in. */
  const IN = 454;
  if (marker) {
    paragraph.SetIndLeft(IN * (levelOf(paragraph) + 1));
    paragraph.SetIndFirstLine(-IN);
  } else {
    paragraph.SetIndLeft(0);
    paragraph.SetIndFirstLine(0);
  }
  if (marker === "1. ") numberLine(paragraph, start);
  else paragraph.SetBullet(Api.CreateBullet(marker ? "•" : ""));
}
