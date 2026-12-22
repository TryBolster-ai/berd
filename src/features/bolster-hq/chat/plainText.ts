import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { splitFiles } from "./files";

type MdNode = {
  type: string;
  value?: string;
  alt?: string;
  children?: MdNode[];
};

const parser = unified().use(remarkParse).use(remarkGfm);
const INLINE = new Set([
  "paragraph",
  "heading",
  "strong",
  "emphasis",
  "delete",
  "link",
  "tableCell",
]);

function textOf(node: MdNode): string {
  if (node.type === "break") return "\n";
  if (!node.children) return node.value ?? node.alt ?? "";
  const separator = INLINE.has(node.type)
    ? ""
    : node.type === "tableRow"
      ? " | "
      : "\n";
  return node.children.map(textOf).join(separator);
}

/** A message's words without Markdown, for places that show plain text, such as a
    task's title. One that only holds files gives their names. */
export function plainText(message: string): string {
  const { body, files } = splitFiles(message);
  return (
    textOf(parser.parse(body) as MdNode).trim() ||
    files.map((f) => f.name).join(", ")
  );
}
