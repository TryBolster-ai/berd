import { newBlockId } from "@hq-shared/page/extensions.mjs";
import type { Editor, Range } from "@tiptap/core";
import type { NodeType, Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";

/* Finding blocks by their id. A position is only right until someone else types, an
   id stays right for as long as the block is there. */

export interface Block {
  node: ProseMirrorNode;
  pos: number;
}

export function blockById(doc: ProseMirrorNode, id: string): Block | null {
  let found: Block | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs.blockId === id) found = { node, pos };
    return !found && !node.isTextblock;
  });
  return found;
}

/** The element a block is shown in. */
export function blockEl(editor: Editor, id: string): HTMLElement | null {
  const at = blockById(editor.state.doc, id);
  const el = at && editor.view.nodeDOM(at.pos);
  return el instanceof HTMLElement ? el : null;
}

/** Changes settings of one block, wherever it is by now. */
export function changeBlock(
  editor: Editor,
  id: string,
  attrs: Record<string, unknown>,
) {
  const at = blockById(editor.state.doc, id);
  if (!at) return;
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(at.pos, undefined, {
      ...at.node.attrs,
      ...attrs,
    }),
  );
}

/** The block of its own that a position is in: a paragraph, or the block itself. */
export function blockAround(
  doc: ProseMirrorNode,
  pos: number,
): (Block & { id: string }) | null {
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (node.attrs.blockId)
      return { node, pos: $pos.before(depth), id: node.attrs.blockId };
  }
  const after = $pos.nodeAfter;
  return after?.attrs.blockId
    ? { node: after, pos, id: after.attrs.blockId }
    : null;
}

/** The closest place around a position where a block of this kind can go: below the
    line, or below the whole table when it is in a cell, which holds only text. */
export function placeBelow(
  doc: ProseMirrorNode,
  pos: number,
  type: NodeType,
): number {
  const $pos = doc.resolve(pos);
  const { parent } = $pos;
  // Between two blocks already.
  if (parent.canReplaceWith($pos.index(), $pos.index(), type)) return pos;
  for (let depth = $pos.depth; depth > 0; depth--) {
    const index = $pos.index(depth - 1);
    if ($pos.node(depth - 1).canReplaceWith(index + 1, index + 1, type))
      return $pos.after(depth);
  }
  return doc.content.size;
}

/** The empty line someone is on, if a block of this kind can stand there instead. */
export function emptyLineAt(
  doc: ProseMirrorNode,
  pos: number,
  type: NodeType,
): Range | null {
  const $pos = doc.resolve(pos);
  const { parent, depth } = $pos;
  if (depth === 0 || parent.type.name !== "paragraph" || parent.content.size)
    return null;
  const index = $pos.index(depth - 1);
  return $pos.node(depth - 1).canReplaceWith(index, index + 1, type)
    ? { from: $pos.before(), to: $pos.after() }
    : null;
}

/**
 * Puts a new block where someone is writing. An empty line becomes the block, and
 * after a line with words it comes below. There is always a line after it to go on
 * writing in.
 *
 * @returns the id of the block, which stays right while others type
 */
export function putBlock(
  editor: Editor,
  block: { type: string; attrs?: Record<string, unknown> },
  at = editor.state.selection.from,
): string {
  const { state, view } = editor;
  const { schema, doc, tr } = state;
  const type = schema.nodes[block.type];
  const node = type.create({ ...block.attrs, blockId: newBlockId() });
  const line = emptyLineAt(doc, at, type);
  const pos = line?.from ?? placeBelow(doc, at, type);
  tr.replaceWith(pos, line?.to ?? pos, node);
  goBelow(tr, pos + node.nodeSize);
  view.dispatch(tr.scrollIntoView());
  return idAt(editor, pos);
}

/** The id of the block that was just put here. TipTap gives the id of a new block
    without text to a new one behind it, so it can be another than it was made with. */
export const idAt = (editor: Editor, pos: number): string =>
  String(editor.state.doc.nodeAt(pos)?.attrs.blockId ?? "");

/** Puts the caret in the line that starts here, and makes one when there is none. */
export function goBelow(tr: Transaction, pos: number) {
  if (!tr.doc.resolve(pos).nodeAfter)
    tr.insert(pos, tr.doc.type.schema.nodes.paragraph.create());
  if (tr.doc.resolve(pos).nodeAfter?.isTextblock)
    tr.setSelection(TextSelection.create(tr.doc, pos + 1));
}

/** Every block of these kinds, wherever it is in the page. */
export function blocksWith(doc: ProseMirrorNode, types: string[]): Block[] {
  const found: Block[] = [];
  doc.descendants((node, pos) => {
    if (types.includes(node.type.name)) found.push({ node, pos });
    return !node.isTextblock;
  });
  return found;
}
