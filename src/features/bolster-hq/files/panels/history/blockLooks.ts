import type { ChangedBlock } from "./pageDiff";
import type { PageNode } from "./pageTree";

/* Words for blocks, for places where a page is shown to read and not to edit. */

const NAMES: Record<string, string> = {
  paragraph: "text",
  heading: "heading",
  bulletList: "bullets",
  orderedList: "numbers",
  taskList: "to-do list",
  blockquote: "quote",
  codeBlock: "code",
  image: "picture",
  tableHeader: "header cell",
  tableCell: "plain cell",
};

/** A block HQ got later has a name that can still be read: "calloutBox" is
    "callout box". */
export const blockName = (type: string) =>
  NAMES[type] ?? type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** What to say in place of something that has no text. */
export function labelOf(node: Pick<PageNode, "type" | "attrs">) {
  const said = ["label", "title", "alt", "name", "latex", "src", "url"]
    .map((key) => node.attrs?.[key])
    .find((value) => typeof value === "string" && value);
  const name = blockName(node.type);
  const label = name.charAt(0).toUpperCase() + name.slice(1);
  return said ? `${label}: ${said}` : label;
}

/** What happened to a block besides its words, in a few of them. */
export function noteOf(block: ChangedBlock): string | null {
  if (block.change === "moved") return "Moved here";
  const { was, type, attrs } = block;
  if (!was) return null;
  if (was.type !== type)
    return `Was ${blockName(was.type)}${was.attrs.level ? ` ${was.attrs.level}` : ""}`;
  if (was.attrs.checked !== attrs.checked)
    return attrs.checked ? "Ticked" : "Not ticked any more";
  if (was.attrs.level !== attrs.level) return `Was heading ${was.attrs.level}`;
  if (Boolean(was.attrs.suggestion) !== Boolean(attrs.suggestion))
    return attrs.suggestion ? "Suggested" : "Suggestion settled";
  if (was.attrs.src !== attrs.src) return `Another ${blockName(type)}`;
  return "Looks different";
}
