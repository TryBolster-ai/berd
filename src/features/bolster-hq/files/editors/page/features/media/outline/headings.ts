import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export interface Heading {
  id: string;
  text: string;
  /** How far in it is, from 0. A page that starts with small headings starts at 0. */
  depth: number;
}

/** The headings of a page in order. Toggles that look like a heading count as one. */
export function headingsOf(doc: ProseMirrorNode): Heading[] {
  const found: { id: string; text: string; level: number }[] = [];
  doc.descendants((node) => {
    const isToggle = node.type.name === "details";
    const level = Number(node.attrs.level);
    const title = isToggle ? node.firstChild : node;
    if (
      (node.type.name === "heading" || isToggle) &&
      level &&
      node.attrs.blockId
    ) {
      const text = title?.textBetween(0, title.content.size, " ", (leaf) =>
        leaf.type.name === "mention" ? String(leaf.attrs.label ?? "") : " ",
      );
      if (text?.trim()) found.push({ id: node.attrs.blockId, text, level });
    }
    return !node.isTextblock;
  });
  const top = Math.min(...found.map((h) => h.level));
  return found.map(({ level, ...heading }) => ({
    ...heading,
    depth: Math.min(level - top, 3),
  }));
}

export const sameHeadings = (a: Heading[], b: Heading[] | null) =>
  b !== null &&
  a.length === b.length &&
  a.every(
    (h, i) =>
      h.id === b[i].id && h.text === b[i].text && h.depth === b[i].depth,
  );

/** Calls back with the headings, and again when one of them is different. */
export function watchHeadings(
  editor: Editor,
  tell: (headings: Heading[]) => void,
): () => void {
  let last: Heading[] = [];
  const look = () => {
    const next = headingsOf(editor.state.doc);
    if (sameHeadings(next, last)) return;
    last = next;
    tell(next);
  };
  tell(last);
  look();
  editor.on("update", look);
  return () => {
    editor.off("update", look);
  };
}
