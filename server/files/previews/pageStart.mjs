import { settle } from "../../shared/page/format.mjs";
import { fileIn } from "../pageLinks.mjs";

/* How a page begins, as a few lines that a small picture of it is made of. The browser
   draws them, so that they are sharp, and dark when HQ is dark. The server picks them,
   because a list of files would otherwise load a whole page for each. The browser used
   to do that, and then guessed from its Markdown what was a heading. */

/** More than fits in the largest tile. */
const MOST_LINES = 18;
const MOST_LETTERS = 160;
const MOST_CELLS = 4;
/** Enough for so many lines, also when some are empty. */
const MOST_BLOCKS = 60;

const cut = (text) => text.slice(0, MOST_LETTERS);

function wordIn({ type, text, attrs }) {
  if (type === "text") return text;
  if (type === "mention")
    return attrs.kind === "person" ? `@${attrs.label}` : `${attrs.label}`;
  return attrs?.latex ?? " ";
}
const wordsIn = (node) =>
  cut((node?.content ?? []).map(wordIn).join("").replace(/\s+/g, " ").trim());

/** What stands before an item of a list. */
const MARKS = {
  bulletList: () => ({ mark: "•" }),
  orderedList: (list, _item, i) => ({
    mark: `${(list.attrs?.start ?? 1) + i}.`,
  }),
  taskList: (_list, item) => ({ done: Boolean(item.attrs?.checked) }),
};

/** An item is its first line, and under it whatever else is in it. */
const listed = (list, depth) =>
  (list.content ?? []).flatMap((item, i) => {
    const [first, ...rest] = item.content ?? [];
    return [
      {
        look: "item",
        ...MARKS[list.type](list, item, i),
        depth,
        text: wordsIn(first),
      },
      ...rest.flatMap((n) => linesOf(n, depth + 1)),
    ];
  });

/** The emoji of a callout. A picture of someone's own is left out. */
const signOf = ({ attrs }) => (attrs?.icon?.length <= 8 ? attrs.icon : "");

const inside = (node, depth) =>
  (node.content ?? []).flatMap((n) => linesOf(n, depth));

const LINES = {
  heading: (node) => [
    { look: "heading", level: node.attrs?.level ?? 1, text: wordsIn(node) },
  ],
  bulletList: listed,
  orderedList: listed,
  taskList: listed,
  blockquote: (node, depth) =>
    inside(node, depth).map((line) =>
      line.look === "text" ? { ...line, look: "quote" } : line,
    ),
  callout(node, depth) {
    const [first, ...rest] = inside(node, depth);
    if (first?.look !== "text") return first ? [first, ...rest] : [];
    return [{ ...first, look: "item", mark: signOf(node) }, ...rest];
  },
  // Closed, as it is for whoever opens the page.
  details: (node, depth) => [
    { look: "item", mark: "▸", depth, text: wordsIn(node.content?.[0]) },
  ],
  codeBlock: (node) =>
    (node.content ?? [])
      .map(wordIn)
      .join("")
      .split("\n", MOST_LINES)
      .map((text) => ({ look: "code", text: cut(text.trimEnd()) })),
  table: (node) =>
    (node.content ?? []).slice(0, MOST_LINES).map((row, i) => ({
      look: "cells",
      isHead: i === 0,
      cells: (row.content ?? [])
        .slice(0, MOST_CELLS)
        .map((cell) => wordsIn(cell.content?.[0])),
    })),
  horizontalRule: () => [{ look: "rule" }],
  bookmark: ({ attrs }) => [
    { look: "text", text: cut(attrs?.title || attrs?.url || "") },
  ],
  blockMath: ({ attrs }) => [{ look: "text", text: cut(attrs?.latex ?? "") }],
  embed: () => [],
  contents: () => [],
};

function linesOf(node, depth) {
  const id = fileIn(node);
  // Only which file. Its name and what it looks like are for those who may see it, and
  // their browser knows that.
  if (id) return [{ look: node.type === "image" ? "picture" : "file", id }];
  if (node.type === "image") return [];
  if (Object.hasOwn(LINES, node.type)) return LINES[node.type](node, depth);
  if (node.type === "paragraph")
    return [{ look: "text", depth, text: wordsIn(node) }];
  return inside(node, depth);
}

const saysSomething = (line) => line.text !== "";

/** @param doc the page as the editor's own structure */
export function pageStart(doc) {
  const start = settle({
    ...doc,
    content: (doc.content ?? []).slice(0, MOST_BLOCKS),
  });
  return inside(start, 0).filter(saysSomething).slice(0, MOST_LINES);
}
