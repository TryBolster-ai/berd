import { all, rename, unwrap } from "./dom";

/* Google Docs, Word and spreadsheets write bold as "font-weight: 700" on a span. Those
   become the real thing. Fonts, sizes and colours are left behind on purpose, so that
   what is pasted looks like the page it is in. */

const MONO = /mono|courier|consolas|menlo|source code/i;

const LOOKS: [tag: string, has: (style: CSSStyleDeclaration) => boolean][] = [
  ["code", (s) => MONO.test(s.fontFamily)],
  ["strong", (s) => s.fontWeight === "bold" || Number(s.fontWeight) >= 600],
  ["em", (s) => s.fontStyle === "italic"],
  ["s", (s) => /line-through/.test(s.textDecoration)],
  ["u", (s) => /underline/.test(s.textDecoration)],
  ["sup", (s) => s.verticalAlign === "super"],
  ["sub", (s) => s.verticalAlign === "sub"],
];

/** Where a look says nothing: headings are bold and links underlined by themselves. */
const ALREADY: Record<string, string> = {
  strong: "h1, h2, h3, h4, h5, h6, th, b, strong",
  u: "a, u",
  em: "em, i",
  code: "pre, code",
};

export function spansToMarks(root: ParentNode) {
  // Google wraps all of it in a <b> that is not bold.
  for (const b of all(root, "b, strong"))
    if (/^(normal|400)$/.test(b.style.fontWeight)) unwrap(b);
  for (const span of all(root, "span[style], font[style]")) {
    for (const [tag, has] of LOOKS)
      if (
        has(span.style) &&
        !(tag in ALREADY && span.closest(ALREADY[tag])) &&
        !(tag === "u" && span.querySelector("a"))
      ) {
        const made = span.ownerDocument.createElement(tag);
        made.append(...span.childNodes);
        span.append(made);
      }
  }
  for (const el of all(root, "span, font"))
    if (!el.dataset.type && !el.dataset.color) unwrap(el);
  // Pages have no small raised text, and "x2" would be wrong for a square.
  for (const el of all(root, "sup, sub")) {
    const digits = el.textContent ?? "";
    const small = [...digits].map((c) => SMALL[el.tagName]?.[c]);
    if (digits && small.every(Boolean)) el.replaceWith(small.join(""));
    else unwrap(el);
  }
  for (const el of all(root, "del, strike")) rename(el, "s");
}

const SMALL: Record<string, Record<string, string>> = {
  SUP: Object.fromEntries(
    [..."0123456789"].map((d, i) => [d, "⁰¹²³⁴⁵⁶⁷⁸⁹"[i]]),
  ),
  SUB: Object.fromEntries(
    [..."0123456789"].map((d, i) => [d, "₀₁₂₃₄₅₆₇₈₉"[i]]),
  ),
};
