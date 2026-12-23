import { blocksOf, isTable } from "./blocks.js";
import { leaveList } from "./inside.js";

/* Lists. In a document a list is a property of its paragraphs: each points to a numbering
   and says which level it has there. */

/** @returns {mark, level, kind} as it shows on the page, or null */
export function listOf(paragraph) {
  const level = paragraph.GetNumbering()?.GetLevelIndex();
  if (level === undefined) return null;
  const words = paragraph.GetText({ Numbering: false });
  const mark = paragraph
    .GetText({ Numbering: true })
    .slice(0, -words.length || undefined)
    .trim();
  // Some programs number every heading with nothing, and it looks like no list.
  if (!mark) return null;
  // "o" is what many programs put before the second level.
  const isNumber = /\d|[a-z]+[.)]|\([a-z]+/i.test(mark);
  return { mark, level, kind: isNumber ? "number" : "bullet" };
}

/** Makes a numbering that starts from one.
    @param kind "bullet", "number", or "clauses" for contracts: 1. then 1.1 then (a) */
export function newNumbering(kind) {
  if (kind === "bullet" || kind === "number")
    return Api.GetDocument().CreateNumbering(
      kind === "bullet" ? "bullet" : "numbered",
    );
  if (kind !== "clauses")
    throw new Error(`"${kind}" is not bullet, number, clauses or none`);
  const numbering = Api.GetDocument().CreateNumbering("numbered");
  const TWIPS_PER_CM = 567;
  const levels = [
    { type: "decimal", form: "%1.", left: 1, hanging: 1 },
    { type: "decimal", form: "%1.%2", left: 1, hanging: 1 },
    { type: "lowerLetter", form: "(%3)", left: 2, hanging: 1 },
    { type: "lowerRoman", form: "(%4)", left: 3, hanging: 1 },
  ];
  levels.forEach(({ type, form, left, hanging }, i) => {
    const level = numbering.GetLevel(i);
    level.SetCustomType(type, form, "left");
    const look = level.GetParaPr();
    look.SetIndLeft(left * TWIPS_PER_CM);
    look.SetIndFirstLine(-hanging * TWIPS_PER_CM);
  });
  return numbering;
}

/** The numbering of the paragraph above, when that is a list of the same kind, so that a
    new point goes on with it and does not start from one again. */
export function numberingAbove(paragraph, kind) {
  if (kind === "clauses") return null;
  const blocks = blocksOf(Api.GetDocument());
  const at = blocks.findIndex(
    (block) => block.GetInternalId() === paragraph.GetInternalId(),
  );
  const above = blocks[at - 1];
  if (!above || isTable(above)) return null;
  // A heading with a number is no list to go on with.
  if (/^heading/i.test(above.GetStyle()?.GetName() ?? "")) return null;
  return listOf(above)?.kind === kind
    ? above.GetNumbering().GetNumbering()
    : null;
}

/** @param points [{paragraph, level}], with 1 for the outer level */
export function makeList(kind, points) {
  const DEEPEST = 9;
  if (points.length === 0) return;
  if (kind === "none") {
    for (const { paragraph } of points) leaveList(paragraph);
    return;
  }
  const numbering =
    numberingAbove(points[0].paragraph, kind) ?? newNumbering(kind);
  for (const { paragraph, level = 1 } of points) {
    const deep = Math.min(Math.max(Math.round(level), 1), DEEPEST) - 1;
    paragraph.SetNumbering(numbering.GetLevel(deep));
    // Programs keep the points of a list close together by this name.
    const style = paragraph.GetStyle()?.GetName() ?? "Normal";
    if (kind !== "clauses" && /^(normal|body text)$/i.test(style))
      paragraph.SetContextualSpacing(true);
  }
}
