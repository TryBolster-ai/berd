import type { AnyExtension } from "@tiptap/core";
import type { Mark, Node } from "@tiptap/pm/model";
import { colorOf } from "../../../../../screen/presence";
import { type Piece, pieceOf, whoOf } from "./piece";

/* How a suggestion looks in the page: always in the colour that person has everywhere
   else in the file. The styles are in suggesting.css. */

export const inkOf = (user: string) => colorOf(whoOf(user).personId);

interface MarkLook {
  mark: Mark;
  HTMLAttributes: Record<string, unknown>;
}

/** Suggested words. */
export const inTheirColour = (extension: AnyExtension): AnyExtension =>
  extension.extend({
    renderHTML({ mark, HTMLAttributes }: MarkLook) {
      const tag = extension.name === "insertion" ? "ins" : "del";
      return [
        tag,
        {
          ...HTMLAttributes,
          class: "b-suggested",
          style: `--who: ${inkOf(String(mark.attrs.user))}`,
        },
        0,
      ];
    },
  });

/** Suggested blocks, and things in the text that are not words. */
export const looksOfBlock = (piece: Piece) => ({
  class: `b-suggested-block is-${piece.kind}`,
  style: `--who: ${inkOf(piece.user)}`,
});

const NAMES: Record<string, string> = {
  paragraph: "line",
  bulletList: "list",
  orderedList: "list",
  taskList: "list of tasks",
  listItem: "list item",
  taskItem: "task",
  horizontalRule: "divider",
  codeBlock: "code",
  blockquote: "quote",
  image: "picture",
  fileBlock: "file",
  blockMath: "formula",
  inlineMath: "formula",
  tableRow: "table row",
  tableCell: "table cell",
  tableHeader: "table cell",
  hardBreak: "line break",
  details: "toggle",
  detailsToggle: "toggle",
};

/** What a block is called in a sentence, such as "heading" or "table row". */
export const nameOfBlock = (node: Node) =>
  NAMES[node.type.name] ??
  node.type.name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

const LONGEST = 80;
const short = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > LONGEST ? `${line.slice(0, LONGEST - 1)}…` : line;
};

/** What a suggestion would do, in two parts: what goes and what comes. */
export function saysOf(doc: Node, from: number, to: number) {
  const gone: string[] = [];
  const come: string[] = [];
  const blocks = { deletion: new Set<string>(), insertion: new Set<string>() };
  doc.nodesBetween(from, to, (node, pos, parent) => {
    const piece = pieceOf(node);
    if (!piece || pos < from) return true;
    const words = piece.kind === "deletion" ? gone : come;
    if (node.isText) words.push(node.text ?? "");
    else {
      blocks[piece.kind].add(nameOfBlock(node));
      const text = node.textBetween(0, node.content.size, " ");
      if (text) words.push(parent?.isTextblock ? text : ` ${text} `);
    }
    return false;
  });
  const say = (words: string[], names: Set<string>) => ({
    text: short(words.join("")),
    // Said when there is no text to show, and when a line became a heading.
    blocks: [...names],
  });
  return {
    gone: say(gone, blocks.deletion),
    come: say(come, blocks.insertion),
  };
}
