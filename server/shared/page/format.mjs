import { readHtmlBlocks, tidyLists } from "./foreign.mjs";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { BLOCKS, newBlockId, pageExtensions } from "./extensions.mjs";
import { fitting } from "./fit.mjs";

const extensions = pageExtensions();
const markdown = new MarkdownManager({ extensions });

/* It leaves "==x==" and "$x$" as they are, which then come back as formatting, and it
   breaks web addresses with "_" in them. TypeScript calls the method private, so the
   random pages in the tests make sure that this still works after an update. */
const escapeText = markdown.escapeMarkdownSyntax.bind(markdown);
markdown.escapeMarkdownSyntax = (text) =>
  text
    .split(/((?:https?:\/\/|www\.)[^\s<]+)/)
    .map((part, i) =>
      i % 2
        ? part
        : escapeText(part).replace(/\$/g, "\\$").replace(/==/g, "\\=\\="),
    )
    .join("");

export const pageSchema = getSchema(extensions);
const fit = fitting(pageSchema);

const withIds = (node) => ({
  ...node,
  ...(BLOCKS.includes(node.type) && {
    attrs: { ...node.attrs, blockId: node.attrs?.blockId ?? newBlockId() },
  }),
  ...(node.content && { content: node.content.map(withIds) }),
});

/** One empty line, so that two people opening a new page do not each add one. */
export const emptyPage = () =>
  withIds({ type: "doc", content: [{ type: "paragraph" }] });

/** Whether there is nothing in a page but empty lines. */
export const isEmptyPage = (page) =>
  (page.content ?? []).every(
    (block) => block.type === "paragraph" && !block.content?.length,
  );

/**
 * Checks content from outside against what a page can hold, and gives each block an
 * id. Throws when it does not fit, instead of saving something no editor can open.
 */
export function readPage(json) {
  const node = pageSchema.nodeFromJSON(withIds(json));
  node.check();
  return node.toJSON();
}

export function markdownToPage(text) {
  const parsed = markdown.parse(tidyLists(readHtmlBlocks(String(text ?? ""))));
  const page = fit({ content: [], ...parsed });
  return page.content.length ? readPage(page) : emptyPage();
}

const SUGGESTED = ["insertion", "deletion"];
const kindOf = (node) =>
  node.attrs?.suggestion?.kind ??
  node.marks?.find((m) => SUGGESTED.includes(m.type))?.type;

/** The page with everything that is proposed in it accepted, or all of it rejected. */
export function settle(node, accept = true) {
  if (!node.content) return node;
  const content = [];
  for (const child of node.content) {
    if (kindOf(child) === (accept ? "deletion" : "insertion")) continue;
    const { marks, attrs, ...rest } = settle(child, accept);
    const left = marks?.filter((m) => !SUGGESTED.includes(m.type)) ?? [];
    const next = {
      ...rest,
      ...(attrs && {
        attrs: attrs.suggestion ? { ...attrs, suggestion: null } : attrs,
      }),
      ...(left.length > 0 && { marks: left }),
    };
    // Text that was only split by a proposal is one piece again.
    const last = content.at(-1);
    if (
      next.type === "text" &&
      last?.type === "text" &&
      JSON.stringify(last.marks) === JSON.stringify(next.marks)
    )
      last.text += next.text;
    else content.push(next);
  }
  return { ...node, content };
}

/** As if every suggestion was accepted, because that is how a reader sees it. */
export const pageToMarkdown = (json) => markdown.serialize(settle(json)).trim();

export function pageToText(json) {
  const node = pageSchema.nodeFromJSON(settle(json));
  return node.textBetween(0, node.content.size, "\n", (leaf) =>
    leaf.type.name === "mention" ? leaf.attrs.label : " ",
  );
}
