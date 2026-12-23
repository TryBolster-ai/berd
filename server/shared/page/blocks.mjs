import { mergeAttributes, Node } from "@tiptap/core";
import {
  Details,
  DetailsContent,
  DetailsSummary,
} from "@tiptap/extension-details";
import {
  containerDirective,
  leafDirective,
  wrap,
  writeAttrs,
} from "./directives.mjs";

/* The blocks Notion has and TipTap does not. */

const attributes = (keys) => () =>
  Object.fromEntries(
    keys.map((key) => [
      key,
      {
        default: null,
        parseHTML: (el) => el.getAttribute(`data-${key}`),
        renderHTML: (attrs) =>
          attrs[key] == null ? {} : { [`data-${key}`]: attrs[key] },
      },
    ]),
  );

/** A block with other blocks in it. */
const box = (name, content, keys, { only, ...more } = {}) =>
  Node.create({
    name,
    group: "block",
    content,
    defining: true,
    addAttributes: attributes(keys),
    parseHTML: () => [{ tag: `div[data-type="${name}"]` }],
    renderHTML: ({ HTMLAttributes }) => [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": name }),
      0,
    ],
    ...containerDirective(name, { keys, only }),
    ...more,
  });

/** A block that is one thing: selected, moved and deleted as a whole. */
const card = (name, keys, written = name) =>
  Node.create({
    name,
    group: "block",
    atom: true,
    draggable: true,
    addAttributes: attributes(keys),
    parseHTML: () => [{ tag: `div[data-type="${name}"]` }],
    renderHTML: ({ HTMLAttributes }) => [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": name }),
    ],
    ...leafDirective(written, keys, name),
  });

/** `tone` is one of the page's colours, see TINTS. */
export const Callout = box("callout", "block+", ["icon", "tone"]);
export const Columns = box("columns", "column{2,5}", [], {
  isolating: true,
  only: "column",
});
/** `width` is its share compared to its neighbours. Empty counts as 1. */
export const Column = box("column", "block+", ["width"], {
  group: "",
  isolating: true,
});
/** A link shown as a card. */
export const Bookmark = card("bookmark", [
  "url",
  "title",
  "description",
  "image",
]);
/** Another site shown in the page, such as a video. */
export const Embed = card("embed", ["url", "height"]);
/** Any file in HQ: `view` is "card" or "preview". */
export const FileBlock = card("fileBlock", ["id", "view", "height"], "file");
/** A page shown as a line that opens it, such as a page inside this one. */
export const PageLink = card("pageLink", ["id"], "page");
export const Database = card("database", ["id", "view"]);
export const Contents = card("contents", []);

const TOGGLE = ["level"];
/** A title that opens and closes what is under it. `level` makes it a heading.
    Whether it is open is each reader's own and not saved in the page. */
export const Toggle = Details.configure({ persist: false }).extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      level: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-level"),
        renderHTML: (a) => (a.level ? { "data-level": a.level } : {}),
      },
    };
  },
  ...containerDirective("details", {
    keys: TOGGLE,
    parse(token, h) {
      const inside = h.parseBlockChildren(token.tokens ?? []);
      return h.createNode("details", token.attributes, [
        h.createNode(
          "detailsSummary",
          undefined,
          h.parseInline(token.label ?? []),
        ),
        h.createNode(
          "detailsContent",
          undefined,
          inside.length ? inside : [{ type: "paragraph" }],
        ),
      ]);
    },
    render(node, h) {
      const [summary, body] = node.content ?? [];
      // It has to stay on the line of the fence.
      const title = h
        .renderChildren(summary?.content ?? [])
        .replace(/ *\n/g, "<br>");
      return wrap(
        `details[${title}]${writeAttrs(node.attrs, TOGGLE)}`,
        h.renderChildren(body?.content ?? [], "\n\n"),
      );
    },
  }),
});
// The toggle above reads and writes both of its parts itself.
export const ToggleTitle = DetailsSummary.extend({
  // Mentions and formulas too, not only text.
  content: "inline*",
  markdownTokenizer: undefined,
});
export const ToggleBody = DetailsContent.extend({
  markdownTokenizer: undefined,
});
