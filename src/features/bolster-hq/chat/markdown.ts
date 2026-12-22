import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";
import {
  defaultMarkdownSerializer,
  MarkdownSerializer,
} from "prosemirror-markdown";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { MENTION } from "./mentionPattern";

/* Messages are stored as Markdown, because agents write it, mods and workflows
   read it, and older messages already hold it. These two functions turn it into
   what the message box edits and back.

   A line in the box is a line in the text. Shift + Enter starts one, and an empty
   line stays an empty line, though several in a row show as one once sent. */

type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  url?: string;
  lang?: string | null;
  start?: number | null;
  ordered?: boolean;
  checked?: boolean | null;
  position?: {
    start: { line: number; offset?: number };
    end: { line: number; offset?: number };
  };
};
type Mark = { type: string; attrs?: Record<string, unknown> };

const parser = unified().use(remarkParse).use(remarkGfm);
/** What the box shows as more than lines of text. */
const BOXED = new Set(["list", "blockquote", "code"]);
const NEW_LINE: JSONContent = { type: "newline" };
const MARKS: Record<string, string> = {
  strong: "bold",
  emphasis: "italic",
  delete: "strike",
};

/** Reads Markdown into the box. What the box cannot edit, such as a table, comes
    in as its plain text, so nothing is lost by editing a message. */
export function readMarkdown(
  text: string,
  tokens: ReadonlySet<string>,
): JSONContent {
  const source = (node: MdNode) =>
    text.slice(node.position?.start.offset, node.position?.end.offset);

  const plain = (value: string, marks: Mark[]): JSONContent[] => {
    const out: JSONContent[] = [];
    const push = (part: string) => {
      if (part) out.push({ type: "text", text: part, marks });
    };
    value.split("\n").forEach((line, i) => {
      if (i > 0) out.push(NEW_LINE);
      let from = 0;
      for (const match of line.matchAll(MENTION)) {
        const token = match[2];
        if (!tokens.has(token.toLowerCase())) continue;
        const at = match.index + match[1].length;
        push(line.slice(from, at));
        out.push({ type: "mention", attrs: { token }, marks });
        from = at + token.length;
      }
      push(line.slice(from));
    });
    return out;
  };

  const inline = (nodes: MdNode[], marks: Mark[] = []): JSONContent[] =>
    nodes.flatMap((node) => {
      if (MARKS[node.type])
        return inline(node.children ?? [], [
          ...marks,
          { type: MARKS[node.type] },
        ]);
      switch (node.type) {
        case "text":
        case "html":
          return plain(node.value ?? "", marks);
        case "inlineCode":
          return [
            { type: "text", text: node.value, marks: [{ type: "code" }] },
          ];
        case "break":
          return [NEW_LINE];
        case "link":
          return inline(node.children ?? [], [
            ...marks,
            { type: "link", attrs: { href: node.url } },
          ]);
        default:
          return plain(source(node), marks);
      }
    });

  /** One paragraph for each line. */
  const paragraphs = (content: JSONContent[]): JSONContent[] => {
    const lines: JSONContent[][] = [[]];
    for (const item of content) {
      if (item === NEW_LINE) lines.push([]);
      else lines[lines.length - 1].push(item);
    }
    return lines.map((line) => ({ type: "paragraph", content: line }));
  };

  const block = (node: MdNode): JSONContent[] => {
    switch (node.type) {
      case "paragraph":
        return paragraphs(inline(node.children ?? []));
      case "heading":
        return paragraphs(inline(node.children ?? [], [{ type: "bold" }]));
      case "blockquote":
        return [{ type: "blockquote", content: blocks(node.children) }];
      case "list":
        return [
          {
            type: node.ordered ? "orderedList" : "bulletList",
            attrs: node.ordered ? { start: node.start ?? 1 } : {},
            content: node.children?.map((item) => {
              const content = blocks(item.children);
              if (content[0].type !== "paragraph")
                content.unshift({ type: "paragraph" });
              if (typeof item.checked === "boolean")
                content[0].content = [
                  { type: "text", text: item.checked ? "[x] " : "[ ] " },
                  ...(content[0].content ?? []),
                ];
              return { type: "listItem", content };
            }),
          },
        ];
      case "code":
        return [
          {
            type: "codeBlock",
            attrs: { language: node.lang ?? null },
            content: node.value ? [{ type: "text", text: node.value }] : [],
          },
        ];
      default:
        return paragraphs(plain(source(node), []));
    }
  };

  const blocks = (nodes: MdNode[] = []): JSONContent[] => {
    const out: JSONContent[] = [];
    let previous: MdNode | undefined;
    for (const node of nodes) {
      // Markdown needs an empty line around lists, quotes and code. Between other
      // parts, which are all lines of text in the box, the writer put it there.
      const gap =
        (node.position?.start.line ?? 0) - (previous?.position?.end.line ?? 0);
      if (
        previous &&
        gap > 1 &&
        ![previous, node].some((n) => BOXED.has(n.type))
      )
        out.push({ type: "paragraph" });
      out.push(...block(node));
      previous = node;
    }
    return out.length > 0 ? out : [{ type: "paragraph" }];
  };

  return {
    type: "doc",
    content: blocks((parser.parse(text) as MdNode).children),
  };
}

const { code } = defaultMarkdownSerializer.marks;
const mark = (open: string) => ({
  open,
  close: open,
  mixable: true,
  expelEnclosingWhitespace: true,
});

const ADDRESS = /((?:https?:\/\/|www\.)[^\s<]+<?)/i;
const isAddress = (text: string) =>
  (parser.parse(text) as MdNode).children?.[0]?.children?.[0]?.type === "link";
const keepSpaces = (spaces: string) =>
  spaces.replace(/\t/g, "    ").replace(/ /g, "\u00a0");
const reference = (char: string) => `&#x${char.codePointAt(0)?.toString(16)};`;

/* Markdown cannot start or end bold between a letter and a sign, as in
   "a**(b)**c". Writing that letter as a character reference allows it. The library
   would add a space instead, which Japanese and Chinese do not have there. */
function needsReference(parent: ProseMirrorNode, index: number) {
  const styles = (i: number) =>
    parent.maybeChild(i)?.marks.filter((m) => m.type.name in STYLES) ?? [];
  const here = styles(index);
  const text = parent.child(index).text ?? "";
  const clash = (i: number, mine = "", theirs = "") =>
    styles(i).some((m) => !m.isInSet(here)) &&
    /[\p{L}\p{N}]/u.test(mine) &&
    /[\p{P}\p{S}]/u.test(theirs);
  const before = parent.maybeChild(index - 1)?.text ?? "";
  const after = parent.maybeChild(index + 1)?.text ?? "";
  return [
    clash(index - 1, [...text][0], [...before].at(-1)),
    clash(index + 1, [...text].at(-1), [...after][0]),
  ];
}
const STYLES = { bold: true, italic: true, strike: true };

const createSerializer = (withEscapes: boolean) =>
  new MarkdownSerializer(
    {
      paragraph(state, node, parent, index) {
        state.renderInline(node);
        const next = index + 1 < parent.childCount && parent.child(index + 1);
        if (!next || next.type !== node.type) state.closeBlock(node);
        else if (node.childCount > 0) state.ensureNewLine();
        else state.write("\n");
      },
      bulletList: (state, node) => state.renderList(node, "  ", () => "- "),
      orderedList(state, node) {
        const start: number = node.attrs.start ?? 1;
        const width = String(start + node.childCount - 1).length + 2;
        state.renderList(node, " ".repeat(width), (i) => `${start + i}. `);
      },
      listItem: (state, node) => state.renderContent(node),
      blockquote: (state, node) =>
        state.wrapBlock("> ", null, node, () => state.renderContent(node)),
      codeBlock(state, node) {
        const longest = Math.max(
          2,
          ...(node.textContent.match(/`+/g) ?? []).map((run) => run.length),
        );
        const fence = "`".repeat(longest + 1);
        // Line by line, so a block in a list or quote stays inside it.
        state.write(`${fence}${node.attrs.language ?? ""}\n`);
        state.text(node.textContent, false);
        state.write("\n");
        state.write(fence);
        state.closeBlock(node);
      },
      mention: (state, node) => state.write(node.attrs.token),
      hardBreak: (state) => state.write("\n"),
      text(state, node, parent, index) {
        let text = node.text ?? "";
        if (node.marks.some((m) => m.type.name === "link")) {
          state.text(text, withEscapes && !isBareLink(parent, index));
          return;
        }
        const next = parent.maybeChild(index + 1);
        // Signs right after an address, such as those that start bold, would
        // become part of it. Pointed brackets end it.
        const address = next?.isText
          ? text.match(/https?:\/\/[^\s<]+$/i)?.[0]
          : undefined;
        const [first, mayEnd] = needsReference(parent, index);
        const last = mayEnd && !address;
        if (first) {
          const [char] = text;
          state.text(reference(char), false);
          text = text.slice(char.length);
        }
        const end = last ? ([...text].at(-1) ?? "") : "";
        text = text.slice(0, text.length - (address ?? end).length);
        if (withEscapes) {
          if (index === 0) {
            // Markdown drops spaces that start a line, or makes code of them.
            text = text.replace(/^[ \t]+/, keepSpaces);
            // "1)" or "+" alone would start a list. The library knows "1. " only.
            const list = text.match(/^(\d*)([.)+])(?=\s|$)/);
            if (list && Boolean(list[1]) !== (list[2] === "+")) {
              state.text(`${list[1]}\\${list[2]}`, false);
              text = text.slice(list[0].length);
            }
          }
          // An address keeps its signs, and the "<" that ends it. A backslash there
          // would become part of the link.
          for (const [i, part] of text.split(ADDRESS).entries()) {
            // Not every one is a link: "https://*.example.com" is plain text.
            if (i % 2 && isAddress(part)) state.text(part, false);
            // The library misses the middle of "___".
            else
              for (const [k, piece] of part.split(/(_{2,})/).entries())
                state.text(
                  k % 2 ? "\\_".repeat(piece.length) : piece,
                  k % 2 === 0,
                );
          }
        } else state.text(text, false);
        if (address) state.text(withEscapes ? `<${address}>` : address, false);
        if (end) state.text(reference(end), false);
      },
    },
    {
      bold: mark("**"),
      italic: mark("*"),
      strike: mark("~~"),
      code,
      link: {
        open: (_state, _mark, parent, index) =>
          isBareLink(parent, index) ? "" : "[",
        // By now the index is past the link.
        close: (_state, link, parent, index) =>
          isBareLink(parent, index - 1)
            ? ""
            : `](${String(link.attrs.href)
                .replace(/\s/g, "%20")
                .replace(/\(/g, "%28")
                .replace(/\)/g, "%29")})`,
      },
    },
    { escapeExtraCharacters: /^=|[<&|]/g },
  );

/** An address written out in full, which needs no Markdown around it. */
function isBareLink(parent: ProseMirrorNode, index: number) {
  const linkAt = (i: number) =>
    parent.maybeChild(i)?.marks.find((m) => m.type.name === "link");
  const link = linkAt(index);
  return (
    link !== undefined &&
    link.attrs.href === parent.child(index).text &&
    // A dot or bracket at the end would not count as part of the address.
    /^https?:.*[\w/]$/.test(link.attrs.href) &&
    // Part of a longer link, such as one that is half bold.
    !linkAt(index - 1)?.eq(link) &&
    !linkAt(index + 1)?.eq(link)
  );
}

/* Markdown that would vanish or turn into something else, though it reads back as
   the words typed. Tables are left out on purpose: typing one makes one. */
const NOT_WRITTEN = new Set([
  "definition",
  "footnoteDefinition",
  "image",
  "thematicBreak",
]);
const hasUnwritten = (node: MdNode): boolean =>
  NOT_WRITTEN.has(node.type) ||
  // A line of dashes under a line of text, and no rows.
  (node.type === "table" && node.children?.length === 1) ||
  Boolean(node.children?.some(hasUnwritten));

const asTyped = createSerializer(false);
const escaped = createSerializer(true);
const write = (serializer: MarkdownSerializer, doc: ProseMirrorNode) =>
  serializer.serialize(doc, { tightLists: true }).trimEnd();

/* Writes what is in the box as Markdown. Backslashes go in only when the message
   would otherwise mean something else: "[WIP] fix a_b" stays as typed, for the
   agents, workflows and copied text that read it raw. */
export function writeMarkdown(
  doc: ProseMirrorNode,
  schema: Schema,
  tokens: ReadonlySet<string>,
): string {
  const simple = write(asTyped, doc);
  const safe = write(escaped, doc);
  if (simple === safe) return simple;
  if (hasUnwritten(parser.parse(simple) as MdNode)) return safe;
  const readBack = schema.nodeFromJSON(readMarkdown(simple, tokens));
  return write(escaped, readBack) === safe ? simple : safe;
}
