/* How words and paragraphs look. The names are those of the steps' fields, and one that is
   left out changes nothing. */

/** @returns {r, g, b} */
export function colorOf(color) {
  const names = {
    black: "#000000",
    white: "#ffffff",
    grey: "#808080",
    gray: "#808080",
    red: "#c00000",
    orange: "#ed7d31",
    yellow: "#ffc000",
    green: "#2e7d32",
    teal: "#00796b",
    blue: "#1f4e9e",
    navy: "#1f3864",
    purple: "#7030a0",
    pink: "#d81b60",
    brown: "#795548",
  };
  const hex = names[String(color).toLowerCase()] ?? String(color);
  const parts = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (!parts) throw new Error(`"${color}" is not a colour like #1f4e9e`);
  const [r, g, b] = parts.slice(1).map((part) => Number.parseInt(part, 16));
  return { r, g, b };
}

/** @param name as people know it. Files call some of them differently inside. */
export function styleOf(name) {
  const doc = Api.GetDocument();
  const all = doc.GetAllStyles().map((style) => style.GetName());
  const same = (one, other) => one.toLowerCase() === other.toLowerCase();
  const known = all.find((one) => same(one, String(name)));
  if (!known) {
    const some = all.filter((one) =>
      /^(normal|title|subtitle|heading \d|quote|list paragraph)$/i.test(one),
    );
    throw new Error(
      `There is no style "${name}" here. Some that there are: ${some.join(", ")}`,
    );
  }
  return doc.GetStyle(known);
}

/** @param target a run or a range */
export function dressWords(target, look) {
  const pr = Api.CreateTextPr();
  // All at once: a range that was changed does not know its place any more.
  if (dressPr(pr, look)) target.SetTextPr(pr);
}

/** @param pr a look for words, also that of a style
    @returns whether it says anything */
export function dressPr(
  pr,
  { bold, italic, underline, strike, color, highlight, size, font },
) {
  if (bold !== undefined) pr.SetBold(bold);
  if (italic !== undefined) pr.SetItalic(italic);
  if (underline !== undefined) pr.SetUnderline(underline);
  if (strike !== undefined) pr.SetStrikeout(strike);
  if (font !== undefined) pr.SetFontFamily(String(font));
  // The editor counts in half points.
  if (size !== undefined) pr.SetFontSize(Math.round(size * 2));
  if (color === "automatic") pr.SetColor(0, 0, 0, true);
  else if (color !== undefined) {
    const { r, g, b } = colorOf(color);
    pr.SetColor(r, g, b, false);
  }
  if (highlight !== undefined) pr.SetHighlight(highlight);
  return [bold, italic, underline, strike, color, highlight, size, font].some(
    (one) => one !== undefined,
  );
}

/** @param target a paragraph, or what a style says about paragraphs */
export function dressParagraph(
  target,
  { align, spaceBefore, spaceAfter, lineSpacing, indent, firstLine, ...more },
) {
  const TWIPS_PER_POINT = 20;
  const TWIPS_PER_CM = 567;
  const LINE = 240;
  if (align !== undefined) {
    const ways = {
      left: "left",
      center: "center",
      centre: "center",
      right: "right",
      justify: "both",
    };
    if (!ways[align])
      throw new Error(`"${align}" is not left, center, right or justify`);
    target.SetJc(ways[align]);
  }
  const twips = (value, unit) => Math.round(value * unit);
  if (spaceBefore !== undefined)
    target.SetSpacingBefore(twips(spaceBefore, TWIPS_PER_POINT), false);
  if (spaceAfter !== undefined)
    target.SetSpacingAfter(twips(spaceAfter, TWIPS_PER_POINT), false);
  if (lineSpacing !== undefined)
    target.SetSpacingLine(twips(lineSpacing, LINE), "auto");
  if (indent !== undefined) target.SetIndLeft(twips(indent, TWIPS_PER_CM));
  if (firstLine !== undefined)
    target.SetIndFirstLine(twips(firstLine, TWIPS_PER_CM));
  if (more.newPage !== undefined) target.SetPageBreakBefore(more.newPage);
  if (more.keepWithNext !== undefined) target.SetKeepNext(more.keepWithNext);
}
