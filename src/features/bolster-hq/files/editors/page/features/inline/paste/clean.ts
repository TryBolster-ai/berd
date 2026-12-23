import {
  all,
  BLOCK,
  hasContent,
  isBlock,
  rename,
  unwrap,
  wrapInside,
} from "./dom";
import { itemLines, repairLists, todoLists, wordLists } from "./lists";
import { spansToMarks } from "./marks";
import { tidyTables } from "./tables";

/** On what is copied from a page of HQ, which needs no cleaning. */
export const OURS = "data-hq-copied";

/** Things of a website that are not its text. */
const NOT_TEXT =
  "script, style, meta, link, title, noscript, template, svg, button, select, textarea, nav, [hidden], .sr-only, .visually-hidden, .anchor, .mw-editsection";

/** Formulas on websites are drawn from their source, which is still in there. */
function formulas(root: ParentNode) {
  for (const drawn of all(root, ".katex, mjx-container, math")) {
    if (!drawn.isConnected && !root.contains(drawn)) continue;
    const latex = drawn.querySelector(
      'annotation[encoding="application/x-tex"]',
    )?.textContent;
    if (!latex) continue;
    const isBlockMath =
      drawn.closest(".katex-display") !== null ||
      drawn.getAttribute("display") === "block";
    const made = drawn.ownerDocument.createElement(
      isBlockMath ? "div" : "span",
    );
    made.dataset.type = isBlockMath ? "block-math" : "inline-math";
    made.dataset.latex = latex.trim();
    (drawn.closest(".katex-display") ?? drawn).replaceWith(made);
  }
}

/** Code with its language, which GitHub, Notion and others each write elsewhere. */
function codeBlocks(root: ParentNode) {
  for (const pre of all(root, "pre")) {
    const around = `${pre.className} ${pre.querySelector("code")?.className ?? ""} ${pre.parentElement?.className ?? ""}`;
    const language =
      /(?:language-|lang-|highlight-source-|brush:\s*)([\w+#-]+)/.exec(
        around,
      )?.[1] ??
      pre.getAttribute("lang") ??
      pre.dataset.language;
    for (const br of all(pre, "br")) br.replaceWith("\n");
    const code = pre.ownerDocument.createElement("code");
    code.textContent = (pre.textContent ?? "").replace(/\n$/, "");
    if (language) code.className = `language-${language}`;
    pre.replaceChildren(code);
  }
}

/** The address a link was made for, without the detour some sites send people on. */
export function realAddress(href: string): string {
  try {
    const url = new URL(href);
    const isGoogle =
      /(^|\.)google\.com$/.test(url.hostname) && url.pathname === "/url";
    const isOutlook = url.hostname.endsWith(
      ".safelinks.protection.outlook.com",
    );
    const real = isGoogle
      ? (url.searchParams.get("q") ?? url.searchParams.get("url"))
      : isOutlook
        ? url.searchParams.get("url")
        : null;
    return real || href;
  } catch {
    return href;
  }
}

function pictures(root: ParentNode) {
  for (const img of all(root, "img") as HTMLImageElement[]) {
    // Sites that load pictures late have the address elsewhere until then.
    const src = img.getAttribute("src") ?? "";
    const real = /^data:image\/(gif|svg)/.test(src)
      ? (img.dataset.src ?? "")
      : src || (img.dataset.src ?? "");
    const isDot =
      Number(img.getAttribute("width") ?? 99) < 3 ||
      Number(img.getAttribute("height") ?? 99) < 3;
    // Emoji of websites are pictures of a character.
    if (img.alt && /^\p{Extended_Pictographic}/u.test(img.alt)) {
      img.replaceWith(img.alt);
      continue;
    }
    if (isDot || !/^(https?:|data:image\/|blob:|hq-file:)/i.test(real)) {
      img.remove();
      continue;
    }
    const kept = img.ownerDocument.createElement("img");
    kept.src = real;
    if (img.alt) kept.alt = img.alt;
    if (img.title) kept.title = img.title;
    img.replaceWith(kept);
  }
  for (const figure of all(root, "figure")) {
    const caption = figure.querySelector("figcaption");
    const pictures = all(figure, "img");
    if (pictures.length === 1 && caption?.textContent) {
      pictures[0].title = caption.textContent.replace(/\s+/g, " ").trim();
      caption.remove();
    }
    unwrap(figure);
  }
}

/** Boxes, toggles and lists of words, in the form a page reads. */
function boxes(root: ParentNode) {
  for (const aside of all(root, "aside")) {
    const box = rename(aside, "div");
    box.dataset.type = "callout";
    // Notion writes the icon as the first letter.
    const icon = /^\s*(\p{Extended_Pictographic}\ufe0f?)\s*/u.exec(
      box.textContent ?? "",
    );
    const text = box.ownerDocument.createTreeWalker(box, 4);
    while (icon && text.nextNode()) {
      const node = text.currentNode;
      if (!node.textContent?.includes(icon[1])) continue;
      node.textContent = node.textContent.replace(icon[1], "").trimStart();
      box.dataset.icon = icon[1];
      break;
    }
    if (![...box.children].some(isBlock)) wrapInside(box, "p");
  }
  for (const toggle of all(root, "details")) {
    const title = toggle.querySelector(":scope > summary");
    const body = toggle.ownerDocument.createElement("div");
    body.dataset.type = "detailsContent";
    title?.remove();
    body.append(...toggle.childNodes);
    if (!hasContent(body))
      body.replaceChildren(toggle.ownerDocument.createElement("p"));
    toggle.append(title ?? toggle.ownerDocument.createElement("summary"), body);
    for (const heading of all(toggle, "summary :is(h1, h2, h3, h4, h5, h6)")) {
      toggle.dataset.level = String(Math.min(3, Number(heading.tagName[1])));
      unwrap(heading);
    }
  }
  for (const term of all(root, "dt")) wrapInside(rename(term, "p"), "strong");
  for (const meaning of all(root, "dd")) rename(meaning, "p");
}

/** Two breaks in a row mean a new paragraph, and empty lines between blocks mean
    nothing, as a page has its own space there. */
function lines(root: ParentNode) {
  for (const br of all(root, "br")) {
    const { nextSibling: next, parentElement: parent } = br;
    if (br.closest("pre, td, th") || !parent) continue;
    const isLoose = !parent.matches(
      "p, li, h1, h2, h3, h4, h5, h6, blockquote",
    );
    const hasBlocks = [...parent.children].some(isBlock);
    if (isLoose && hasBlocks) br.remove();
    else if (next?.nodeName === "BR" && parent.tagName === "P") {
      const rest = parent.ownerDocument.createElement("p");
      while (br.nextSibling) rest.append(br.nextSibling);
      br.remove();
      rest.firstChild?.remove();
      parent.after(rest);
    }
  }
  for (const el of all(root, "p, div, h1, h2, h3, h4, h5, h6").reverse())
    if (!hasContent(el) && !el.dataset.type && !el.closest("details, td, th"))
      el.remove();
}

/** A section of a website is no block of its own, only what is in it. */
function sections(root: ParentNode) {
  for (const el of all(root, "div, section, article, header, footer, main"))
    if (!el.dataset.type && el.querySelector(BLOCK)) {
      // Text next to blocks needs a line of its own first.
      let line: Element | null = null;
      for (const child of [...el.childNodes]) {
        const isGap =
          child.nodeType === Node.TEXT_NODE && !child.textContent?.trim();
        if (isBlock(child)) line = null;
        else if (line) line.append(child);
        else if (!isGap) {
          line = el.ownerDocument.createElement("p");
          child.replaceWith(line);
          line.append(child);
        }
      }
      unwrap(el);
    }
}

/**
 * Makes what someone copied elsewhere into plain HTML with only what a page can hold:
 * headings, lists, to-dos, tables, toggles, code, formulas, links and pictures.
 *
 * It knows the ways of Google Docs, Word, Notion, GitHub and spreadsheets. Everything
 * else goes by what the HTML says.
 */
export function cleanHtml(html: string): string {
  // Word hides its bullets in comments that only Outlook reads.
  const source = html.replace(/<!\[(?:if|endif)[^>]*>/gi, "");
  const { body } = new DOMParser().parseFromString(source, "text/html");
  if (body.querySelector(`[${OURS}]`)) return html;

  for (const el of all(body, "[data-pm-slice]"))
    el.removeAttribute("data-pm-slice");
  formulas(body);
  for (const el of all(body, NOT_TEXT)) el.remove();
  // Signs and copies for the eye only. Some sites do this to pictures as well.
  for (const el of all(body, "[aria-hidden='true']"))
    if (!el.querySelector("img")) el.remove();
  for (const el of all(body, "o\\:p")) unwrap(el);
  for (const el of all(
    body,
    "[style*='display:none'], [style*='display: none']",
  ))
    el.remove();
  for (const title of all(body, "p.MsoTitle")) rename(title, "h1");

  codeBlocks(body);
  wordLists(body);
  repairLists(body);
  todoLists(body);
  itemLines(body);
  spansToMarks(body);
  pictures(body);
  boxes(body);
  for (const a of all(body, "a[href]") as HTMLAnchorElement[]) {
    a.setAttribute("href", realAddress(a.getAttribute("href") ?? ""));
    // A picture that is a link: only the picture is kept.
    if (!a.textContent?.trim()) unwrap(a);
  }
  lines(body);
  tidyTables(body);
  sections(body);

  const text = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (text.nextNode()) {
    const node = text.currentNode;
    // Fixed spaces, put there to keep a look, would never break at a line's end.
    if (!node.parentElement?.closest("pre"))
      node.textContent = (node.textContent ?? "").replace(/\u00a0/g, " ");
  }
  return body.innerHTML;
}
