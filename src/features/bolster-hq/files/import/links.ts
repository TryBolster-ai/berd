import { outsideCode } from "@hq-shared/page/foreign.mjs";
import type { Item } from "./plan";

/* Links between the files of an export, as links between files in HQ. */

const URL = String.raw`<([^>\n]*)>|((?:[^()\s]|\([^()\s]*\))*)`;
const LINK = new RegExp(
  String.raw`(!?)\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\((?:${URL})(?:\s+"[^"\n]*")?\)`,
  "g",
);
/** Obsidian's `[[Page|shown]]` and `![[picture.png]]`. */
const WIKI = /(!?)\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g;

const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const isPicture = (item: Item) =>
  item.kind === "file" && PICTURE.test(item.path);

/* A link that is a whole line is a block in Notion: the page or file itself. */
const BLOCKS = { page: "page", database: "database", file: "file", folder: "" };

export function rewriteLinks(
  markdown: string,
  find: (href: string) => Item | null,
) {
  /** What the page shows, which becomes a part of it. */
  const shown = new Set<Item>();
  const write = (item: Item, label: string, whole: boolean) => {
    if (item.kind === "file") shown.add(item);
    if (isPicture(item)) return `![${label}](hq-file:${item.key})`;
    const block = whole && BLOCKS[item.kind];
    if (block) return `::${block}{id="${item.key}"}`;
    return `[@${item.title.replace(/[[\]]/g, "")}](mention:file/${item.key})`;
  };
  const text = outsideCode(markdown, (part) =>
    part
      .split("\n")
      .map((line) => {
        const swap = (
          found: string,
          href: string,
          label: string,
          picture: boolean,
        ) => {
          const item = find(href);
          if (!item) return found;
          // Notion gives a picture its file name as text.
          const caption = !picture || label === item.title ? "" : label;
          return write(item, caption, line.trim() === found);
        };
        return line
          .replace(LINK, (found, bang, label, quoted, plain) =>
            swap(found, quoted ?? plain, label, Boolean(bang)),
          )
          .replace(WIKI, (found, bang, name, label) =>
            swap(found, name.trim(), label ?? "", Boolean(bang)),
          );
      })
      .join("\n"),
  );
  return { text, shown };
}

/** Notion and most others start a page with its name, which HQ keeps apart. */
export function takeTitle(markdown: string, title: string) {
  const [, first, rest] =
    /^\s*#[ \t]+([^\n]+?)[ \t]*(?:\n([\s\S]*))?$/.exec(markdown) ?? [];
  if (!first) return { title, text: markdown };
  const plain = first.replace(/\\([\\`*_[\]#])/g, "$1");
  // Long names are cut off in the name of the file.
  const same = plain.toLowerCase().startsWith(title.toLowerCase().slice(0, 20));
  return same
    ? { title: plain, text: (rest ?? "").replace(/^\n+/, "") }
    : { title, text: markdown };
}
