import { Code } from "@tiptap/extension-code";
import { CodeBlock } from "@tiptap/extension-code-block";
import { HardBreak } from "@tiptap/extension-hard-break";
import { Image } from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { InlineMath } from "@tiptap/extension-mathematics";
import { Paragraph } from "@tiptap/extension-paragraph";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from "@tiptap/extension-table";
import { paragraphOf } from "./directives.mjs";

/* TipTap's own blocks, with their Markdown repaired. As they come, a page that goes
   to Markdown and back changes: code that shows a code fence loses its end, "$5 and
   $10" becomes a formula, and a paragraph that starts with "- " becomes a list.
   Agents and the company brain send pages through Markdown all the time. */

/* What would be read as the start of another kind of block. */
const LOOKS_LIKE_BLOCK =
  /^(\s{0,3})(?:(\d+)([.)])(?=\s|$)|(#{1,6}(?=\s|$)|[+-](?=\s|$)|[-=]{2,}\s*$|:{2,}|`{3,}|\||([-*_])(?:\s*\5){2,}\s*$))/gm;

export const PageParagraph = Paragraph.extend({
  renderMarkdown(node, h, context) {
    const text = (this?.parent ?? Paragraph.config.renderMarkdown)(
      node,
      h,
      context,
    );
    return text.replace(LOOKS_LIKE_BLOCK, (_, space, number, dot, other) =>
      number ? `${space}${number}\\${dot}` : `${space}\\${other}`,
    );
  },
});

/** Can also be bold, a link or a proposal to remove it. TipTap's cannot. */
export const PageInlineCode = Code.extend({ excludes: "" });

export const PageCode = CodeBlock.extend({
  // TipTap leaves out code with spaces before its fence, which Markdown allows.
  parseMarkdown: ({ lang, text }, h) =>
    h.createNode(
      "codeBlock",
      { language: lang || null },
      text ? [h.createTextNode(text)] : [],
    ),
  // Nothing else can be on code, but changes to it can be proposed.
  marks: "insertion deletion",
  addAttributes() {
    return { ...this.parent?.(), wrap: { default: null, rendered: false } };
  },
  renderMarkdown(node) {
    const text = (node.content ?? []).map((t) => t.text).join("");
    const inside = [...text.matchAll(/`{3,}/g)].map((m) => m[0].length + 1);
    const fence = "`".repeat(Math.max(3, ...inside));
    return `${fence}${node.attrs?.language ?? ""}\n${text}\n${fence}`;
  },
});

/* A line break in a table cell can only be written as <br>. */
export const PageBreak = HardBreak.extend({
  markdownTokenizer: {
    name: "br",
    level: "inline",
    start: (text) => text.search(/<br/i),
    tokenize(text) {
      const found = /^<br\s*\/?>/i.exec(text);
      return found ? { type: "br", raw: found[0] } : undefined;
    },
  },
});

const tableTokenizer = Table.config.markdownTokenizer;
export const PageTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      /** The first row or column stands out, as in Notion. */
      headerRow: { default: null, rendered: false },
      headerColumn: { default: null, rendered: false },
    };
  },
  markdownTokenizer: {
    ...tableTokenizer,
    start: (text) => tableTokenizer.start(paragraphOf(text)),
  },
  // The empty lines it adds around itself would come back as empty paragraphs.
  renderMarkdown: (node, h) => Table.config.renderMarkdown(node, h).trim(),
});

/* One paragraph in each cell, as in Notion, because Markdown cannot hold more. No
   merged cells for the same reason. */
export const PageRow = TableRow;
export const PageCell = TableCell.extend({ content: "paragraph" });
export const PageHead = TableHeader.extend({ content: "paragraph" });

const taskTokenizer = TaskList.config.markdownTokenizer;
export const PageTasks = TaskList.extend({
  markdownTokenizer: {
    ...taskTokenizer,
    // Without this, any list with a task further down was read as tasks.
    tokenize: (text, ...rest) =>
      /^\s*[-+*]\s+\[[ xX]\]/.test(text)
        ? taskTokenizer.tokenize(text, ...rest)
        : undefined,
  },
});
export const PageTask = TaskItem.configure({ nested: true });

/* Pandoc's rule for "$x$": no space inside the dollars and no digit after them, so
   that amounts of money stay amounts of money. */
export const PageInlineMath = InlineMath.extend({
  markdownTokenizer: {
    name: "inlineMath",
    level: "inline",
    start: (text) => text.indexOf("$"),
    tokenize(text) {
      const found = /^\$(?![\s$])((?:\\.|[^$\\\n])*?[^\s\\$])\$(?![\d$])/.exec(
        text,
      );
      return found
        ? { type: "inlineMath", raw: found[0], latex: found[1] }
        : undefined;
    },
  },
});

/**
 * A picture. One that was uploaded has `hq-file:<id>` as its address: it is a file
 * inside the page, so whoever can open the page can see it and nobody else.
 * `title` is its caption, which Markdown can carry.
 */
export const PageImage = Image.configure({ allowBase64: false }).extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      /** Share of the page's width, from 0.1 to 1. Empty is its own size. */
      width: { default: null },
      height: { default: null, rendered: false },
      align: { default: null },
    };
  },
});
