import { pageToMarkdown } from "@hq-shared/page/format.mjs";
import type { JSONContent } from "@tiptap/core";
import {
  type DOMOutputSpec,
  DOMSerializer,
  Fragment,
  type Node as ProseMirrorNode,
  type Schema,
  type Slice,
} from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { fileLink } from "@/features/bolster-hq/files/links";
import { fileOf } from "@/features/bolster-hq/files/useFiles";
import { NO_ACCESS } from "../common/files";
import { nameOfMention } from "../mentions/mentions";
import { OURS } from "./clean";

/* What other apps get when something is copied from a page: ordinary HTML and, as text,
   Markdown. Blocks that only HQ has become the closest thing others know, such as a
   link. The HTML also holds all of the block itself, so nothing is lost between pages. */

const nameOf = (id: string) => {
  const file = fileOf(id);
  return file ? file.title || "Untitled" : NO_ACCESS;
};

/** Where a card leads, for the places that have no cards. */
function linkOf({
  type,
  attrs,
}: Pick<ProseMirrorNode, "attrs"> & { type: string }) {
  switch (type) {
    case "bookmark":
      return { text: attrs.title || attrs.url, href: attrs.url };
    case "embed":
      return { text: attrs.url, href: attrs.url };
    case "pageLink":
    case "fileBlock":
    case "database":
      return attrs.id
        ? { text: nameOf(attrs.id), href: fileLink(attrs.id) }
        : null;
    default:
      return null;
  }
}

/** The element a block has anyway, with something in it that others can read. */
const filled =
  (
    base: (node: ProseMirrorNode) => DOMOutputSpec,
    inside: (node: ProseMirrorNode) => DOMOutputSpec | string | null,
  ) =>
  (node: ProseMirrorNode): DOMOutputSpec => {
    const spec = base(node);
    const content = inside(node);
    return Array.isArray(spec) && content
      ? [spec[0], ...spec.slice(1).filter((part) => part !== 0), content]
      : spec;
  };

/** Settings the elements of a page leave out, such as the bold first row of a table. They
    used to be gone from a copy as well. */
const NOT_WRITTEN = {
  table: ["headerRow", "headerColumn"],
  codeBlock: ["wrap"],
};

const withLooks =
  (base: (node: ProseMirrorNode) => DOMOutputSpec, looks: string[]) =>
  (node: ProseMirrorNode): DOMOutputSpec => {
    const [tag, attrs, ...inside] = base(node) as [
      string,
      object,
      ...unknown[],
    ];
    const said = looks.filter((name) => node.attrs[name]);
    const all = Object.fromEntries(said.map((name) => [name, "true"]));
    return [tag, { ...attrs, ...all }, ...inside];
  };

export function copySerializer(schema: Schema): DOMSerializer {
  const { nodes, marks } = DOMSerializer.fromSchema(schema);
  const own = { ...nodes };
  for (const name of ["bookmark", "embed", "pageLink", "fileBlock", "database"])
    own[name] = filled(nodes[name], (node) => {
      const link = linkOf({ type: name, attrs: node.attrs });
      return link?.href ? ["a", { href: link.href }, link.text] : null;
    });
  for (const [name, looks] of Object.entries(NOT_WRITTEN))
    own[name] = withLooks(nodes[name], looks);
  own.mention = filled(nodes.mention, (node) =>
    node.attrs.kind === "file"
      ? ["a", { href: fileLink(node.attrs.id) }, nameOfMention(node.attrs)]
      : nameOfMention(node.attrs),
  );
  // On the page itself a picture is drawn without its address.
  own.image = (node) => {
    const [tag, attrs] = nodes.image(node) as [string, object];
    return [tag, { ...attrs, src: node.attrs.src }];
  };
  own.inlineMath = filled(nodes.inlineMath, (n) => `$${n.attrs.latex}$`);
  own.blockMath = filled(nodes.blockMath, (n) => `$$${n.attrs.latex}$$`);

  class Copy extends DOMSerializer {
    override serializeFragment(
      ...args: Parameters<DOMSerializer["serializeFragment"]>
    ) {
      const made = super.serializeFragment(...args);
      if (made instanceof DocumentFragment)
        // Pasting it in a page again then leaves it as it is.
        made.firstElementChild?.setAttribute(OURS, "");
      return made;
    }
  }
  return new Copy(own, marks);
}

/** The page without what only HQ understands, for Markdown that others read. */
export function forElsewhere(node: JSONContent): JSONContent[] {
  const { type = "", attrs = {}, content } = node;
  const inside = content?.flatMap(forElsewhere);
  const link = linkOf({ type, attrs });
  const line = (text: string, href?: string): JSONContent => ({
    type: "text",
    text,
    ...(href && { marks: [{ type: "link", attrs: { href } }] }),
  });
  if (link)
    return [{ type: "paragraph", content: [line(link.text, link.href)] }];
  switch (type) {
    case "mention": {
      const isFile = attrs.kind === "file";
      const name = nameOfMention(attrs);
      return [line(name, isFile ? fileLink(attrs.id) : undefined)];
    }
    case "image":
      return attrs.src?.startsWith("hq-file:") ? [] : [node];
    case "contents":
      return [];
    case "columns":
    case "column":
      return inside ?? [];
    case "callout":
      return [
        {
          type: "blockquote",
          content: attrs.icon
            ? [
                { type: "paragraph", content: [line(attrs.icon)] },
                ...(inside ?? []),
              ]
            : inside,
        },
      ];
    case "details": {
      const [title, body] = content ?? [];
      return [
        attrs.level
          ? { type: "heading", attrs: { level: Number(attrs.level) } }
          : { type: "paragraph" },
      ]
        .map((made) => ({
          ...made,
          content: (title?.content ?? []).flatMap(forElsewhere),
        }))
        .concat((body?.content ?? []).flatMap(forElsewhere) as never[]);
    }
    default:
      return [{ ...node, ...(content && { content: inside }) }];
  }
}

/** Copied blocks as Markdown. A part of one line is only its words, because that is
    what people paste into a search or a name. */
export function copyText(slice: Slice, view: EditorView): string {
  const { content } = slice;
  const only = singleLine(content);
  if (only)
    return only.textBetween(0, only.content.size, "\n", (leaf) =>
      leaf.type.name === "mention"
        ? nameOfMention(leaf.attrs)
        : leaf.type.name === "hardBreak"
          ? "\n"
          : leaf.type.name === "inlineMath"
            ? leaf.attrs.latex
            : "",
    );
  const { $from, to } = view.state.selection;
  const parent = $from.node($from.sharedDepth(to));
  // Some items of a list, which mean nothing without it.
  const needsParent =
    content.firstChild && /Item$|^table/.test(content.firstChild.type.name);
  const blocks = needsParent ? Fragment.from(parent.copy(content)) : content;
  return pageToMarkdown({
    type: "doc",
    content: (blocks.toJSON() as JSONContent[]).flatMap(forElsewhere),
  }).trim();
}

/** The one paragraph, heading or line of code that everything copied is in. */
function singleLine(content: Fragment): ProseMirrorNode | null {
  if (content.childCount !== 1) return null;
  const { firstChild } = content;
  if (!firstChild || firstChild.isAtom) return null;
  if (firstChild.isTextblock) return firstChild;
  return singleLine(firstChild.content);
}
