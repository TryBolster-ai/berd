/* Small changes to the HTML someone pastes. */

export const all = (root: ParentNode, selector: string): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>(selector),
];

/** Takes an element away and leaves what is in it. */
export const unwrap = (el: Element) => el.replaceWith(...el.childNodes);

/** The same content in another element. */
export function rename(el: Element, tag: string): HTMLElement {
  const made = el.ownerDocument.createElement(tag);
  made.append(...el.childNodes);
  el.replaceWith(made);
  return made;
}

/** Puts what is in an element into another one inside it. */
export function wrapInside(el: Element, tag: string): HTMLElement {
  const made = el.ownerDocument.createElement(tag);
  made.append(...el.childNodes);
  el.append(made);
  return made;
}

export const BLOCK =
  "p, div, h1, h2, h3, h4, h5, h6, ul, ol, li, table, blockquote, pre, hr, details, figure, section, article, aside, dl, dt, dd, img, header, footer, main";

export const isBlock = (node: Node): node is Element =>
  node instanceof Element && node.matches(BLOCK);

/** Text or something else to see. */
export const hasContent = (el: Element) =>
  Boolean(el.textContent?.trim()) ||
  el.querySelector("img, hr, table, input, iframe, [data-latex]") !== null;
