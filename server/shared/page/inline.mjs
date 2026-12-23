import { Extension, Mark, mergeAttributes, Node } from "@tiptap/core";

const attribute = (key) => ({
  default: null,
  parseHTML: (el) => el.getAttribute(`data-${key}`),
  renderHTML: (attrs) =>
    attrs[key] == null ? {} : { [`data-${key}`]: attrs[key] },
});

const MENTION = /^\[@((?:\\.|[^\]\\\n])+)\]\(mention:([\w-]+)\/([^)\s]+)\)/;

/**
 * A person, a file or a day in the text. `kind` is "person", "file" or "date", and
 * `id` the person's or file's id or the day as 2026-12-24.
 *
 * `[@Ann](mention:person/u1)` in Markdown, which is still a readable link elsewhere.
 * `label` is what it was called then. The editor shows its name as it is now.
 */
export const Mention = Node.create({
  name: "mention",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({
    kind: attribute("kind"),
    id: attribute("id"),
    label: attribute("label"),
  }),
  parseHTML: () => [{ tag: 'span[data-type="mention"]' }],
  renderHTML: ({ node, HTMLAttributes }) => [
    "span",
    mergeAttributes(HTMLAttributes, { "data-type": "mention" }),
    `@${node.attrs.label}`,
  ],
  renderText: ({ node }) => `@${node.attrs.label}`,
  markdownTokenizer: {
    name: "mention",
    level: "inline",
    start: (text) => text.indexOf("[@"),
    tokenize(text) {
      const found = MENTION.exec(text);
      if (!found) return undefined;
      const [raw, label, kind, id] = found;
      return {
        type: "mention",
        raw,
        attributes: {
          label: label.replace(/\\(.)/g, "$1"),
          kind,
          id: decodeURIComponent(id),
        },
      };
    },
  },
  parseMarkdown: (token, h) => h.createNode("mention", token.attributes),
  renderMarkdown: ({ attrs }) =>
    `[@${String(attrs.label).replace(/([\\[\]])/g, "\\$1")}](mention:${attrs.kind}/${encodeURIComponent(attrs.id)})`,
});

/** The colours a page has, for text and with "-bg" behind it. Names and not
    values, so that each looks right in light and in dark. */
export const TINTS = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
];

/** Coloured text. Markdown has no form for it, so it is not in downloads. */
export const Tint = Mark.create({
  name: "tint",
  addAttributes: () => ({ color: attribute("color") }),
  parseHTML: () => [{ tag: "span[data-color]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", HTMLAttributes, 0],
});

/* What someone proposes instead of changing it: text to add and text to remove, with
   whose idea it is. Accepting or rejecting it takes the mark away again. The names
   and `id` are those of prosemirror-suggest-changes. */
const suggestion = (name, tag) =>
  Mark.create({
    name,
    inclusive: name === "insertion",
    excludes: "insertion deletion",
    addAttributes: () => ({ id: attribute("id"), user: attribute("user") }),
    parseHTML: () => [{ tag: `${tag}[data-id]` }],
    renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
  });
export const Insertion = suggestion("insertion", "ins");
export const Deletion = suggestion("deletion", "del");

/**
 * Settings that several kinds of block share.
 *
 * - `tint`: the colour of a whole block, see TINTS.
 * - `indent`: how far a block is moved in with Tab. Blocks that can hold others, such
 *   as list items, take them in for real instead.
 * - `suggestion`: `{ kind, id, user }` for a whole block someone proposes to add or
 *   remove. A setting, because Yjs only keeps marks that are on text.
 */
export const looks = ({ tinted, indented, suggested }) =>
  Extension.create({
    name: "looks",
    addGlobalAttributes: () => [
      { types: tinted, attributes: { tint: attribute("tint") } },
      {
        types: indented,
        attributes: {
          indent: {
            default: null,
            parseHTML: (el) => Number(el.getAttribute("data-indent")) || null,
            renderHTML: (a) => (a.indent ? { "data-indent": a.indent } : {}),
          },
        },
      },
      {
        types: suggested,
        attributes: {
          suggestion: {
            default: null,
            parseHTML: () => null,
            renderHTML: (a) =>
              a.suggestion ? { "data-suggestion": a.suggestion.kind } : {},
          },
        },
      },
    ],
  });
