import { all, hasContent, rename, wrapInside } from "./dom";

/* Lists from other apps, which are often not lists at all, or lists in lists the wrong
   way. Afterwards they are what a page has: items that hold the lists below them. */

/** A line of a list as Word writes it: a paragraph that knows how far in it is. */
interface Line {
  el: Element;
  level: number;
  tag: "ul" | "ol";
  start: number | null;
  /** Word gives every list a name. Two lists can stand right below each other. */
  list?: string;
}

/** Builds one list of lines that stand below each other. Returns what comes in place. */
function nest(doc: Document, lines: Line[]): Element {
  const top = doc.createElement(lines[0].tag);
  if (lines[0].start) top.setAttribute("start", String(lines[0].start));
  const open: { list: Element; level: number }[] = [
    { list: top, level: lines[0].level },
  ];
  for (const { el, level, tag, start } of lines) {
    while (open.length > 1 && level < open[open.length - 1].level) open.pop();
    let here = open[open.length - 1];
    if (open.length > 1 && here.list.tagName.toLowerCase() !== tag) {
      open.pop();
      here = open[open.length - 1];
    }
    const parent = here.list.lastElementChild;
    if (level > here.level && parent) {
      const list = doc.createElement(tag);
      if (start && start > 1) list.setAttribute("start", String(start));
      parent.append(list);
      here = { list, level };
      open.push(here);
    }
    const item = doc.createElement("li");
    for (const { name, value } of [...el.attributes])
      if (/^(role|aria-checked|class)$/.test(name))
        item.setAttribute(name, value);
    const text = doc.createElement("p");
    text.append(...el.childNodes);
    item.append(text);
    here.list.append(item);
  }
  return top;
}

/** Replaces runs of neighbours that are lines of lists by real lists. */
function gather(root: ParentNode, lineOf: (el: Element) => Line | null) {
  const parents = new Set(all(root, "*").map((el) => el.parentElement));
  for (const parent of parents) {
    if (!parent) continue;
    let run: Line[] = [];
    const end = (before: Element | null) => {
      if (run.length === 0) return;
      const list = nest(parent.ownerDocument, run);
      parent.insertBefore(list, before);
      for (const { el } of run) el.remove();
      run = [];
    };
    for (const child of [...parent.children]) {
      const line = lineOf(child);
      if (!line) {
        end(child);
        continue;
      }
      const [first] = run;
      const isOther = line.tag !== first?.tag || line.list !== first?.list;
      if (first && line.level <= first.level && isOther) end(child);
      run.push(line);
    }
    end(null);
  }
}

const NUMBERED = /^\(?(\d+|[a-z]|[ivxlc]+)[.)]/i;

/** Word: paragraphs with "mso-list: l0 level2" and their bullet as text. */
export function wordLists(root: ParentNode) {
  gather(root, (el) => {
    const style = el.getAttribute("style") ?? "";
    const level = /mso-list:[^;]*level(\d+)/i.exec(style)?.[1];
    if (!level) return null;
    let marker = "";
    for (const span of all(el, "span"))
      if (/mso-list:\s*Ignore/i.test(span.getAttribute("style") ?? "")) {
        marker = (span.textContent ?? "").trim();
        span.remove();
      }
    const number = NUMBERED.exec(marker)?.[1];
    return {
      el,
      level: Number(level),
      tag: number ? "ol" : "ul",
      start: Number(number) || null,
      list: /\blfo\d+/i.exec(style)?.[0],
    };
  });
}

/** Google Docs puts a deeper list next to the item it belongs to, and Word on the web
    makes a list of its own of every line. */
export function repairLists(root: ParentNode) {
  for (const list of all(root, "ul > ul, ul > ol, ol > ul, ol > ol")) {
    const item = list.previousElementSibling;
    if (item?.tagName === "LI") item.append(list);
    else {
      const made = list.ownerDocument.createElement("li");
      list.replaceWith(made);
      made.append(list);
    }
  }
  for (const wrapper of all(root, "div.ListContainerWrapper"))
    wrapper.replaceWith(...wrapper.childNodes);
  gather(root, (el) => {
    const item = el.firstElementChild;
    const level = item?.getAttribute("data-aria-level");
    if (!/^[UO]L$/.test(el.tagName) || !item || !level) return null;
    return {
      el: item,
      level: Number(level),
      tag: el.tagName === "OL" ? "ol" : "ul",
      start: Number(el.getAttribute("start")) || null,
    };
  });
  for (const list of all(root, "ul, ol")) if (!hasContent(list)) list.remove();
}

/** Whether an item is something to tick off, and if so whether it is done. */
function checkOf(item: Element): boolean | null {
  const role = item.getAttribute("role");
  if (role === "checkbox") return item.getAttribute("aria-checked") === "true";
  const box = item.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (box && box.closest("li") === item) return box.hasAttribute("checked");
  // Notion and plain text.
  const typed = /^\s*\[([ xX])\]\s/.exec(item.textContent ?? "");
  return typed ? typed[1] !== " " : null;
}

/** Lists with boxes to tick, however the other app writes them. */
export function todoLists(root: ParentNode) {
  for (const list of all(root, "ul, ol")) {
    if (list.dataset.type === "taskList") continue;
    const items = [...list.children].filter((c) => c.tagName === "LI");
    if (items.length === 0 || checkOf(items[0]) === null) continue;
    const todos = rename(list, "ul");
    todos.dataset.type = "taskList";
    for (const item of items as HTMLElement[]) {
      item.dataset.type = "taskItem";
      item.dataset.checked = String(checkOf(item) ?? false);
      // Google Docs has a picture of the box as well, in front of the text.
      for (const box of all(
        item,
        'input, [aria-roledescription="checkbox"], :scope > img:first-child',
      ))
        if (box.closest("li") === item) box.remove();
      const walker = item.ownerDocument.createTreeWalker(item, 4);
      const text = walker.nextNode();
      if (text?.textContent)
        text.textContent = text.textContent.replace(/^\s*\[[ xX]\]\s/, "");
    }
  }
}

/** An item starts with a line of text, so a heading in one becomes bold text. */
export function itemLines(root: ParentNode) {
  for (const heading of all(root, "li > :is(h1, h2, h3, h4, h5, h6)"))
    if (!heading.previousElementSibling)
      wrapInside(rename(heading, "p"), "strong");
}
