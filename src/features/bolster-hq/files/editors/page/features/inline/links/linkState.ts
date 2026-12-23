import type { Editor, Range } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { holdText } from "../common/held";
import { perEditor } from "../common/perEditor";

interface LinkState {
  /** The small form about the held text is open, with the address it has now. */
  editing: { url: string } | null;
  /** The link a mouse rests on. */
  hovered: HTMLAnchorElement | null;
  /** An address that was just pasted alone, and the choice the arrow keys are on. It
      is -1 at first, so that Enter still starts a new line. */
  pasted: { url: string; active: number } | null;
}

export const linkState = perEditor<LinkState>(() => ({
  editing: null,
  hovered: null,
  pasted: null,
}));

export interface LinkAt extends Range {
  url: string;
}

/** The whole link around a place in the text. Two that touch and lead elsewhere are
    two links, also when a part of one is bold. */
export function linkAt(state: EditorState, pos: number): LinkAt | null {
  const $pos = state.doc.resolve(pos);
  const { parent } = $pos;
  if (!parent.isTextblock) return null;
  const urlOf = (index: number) =>
    parent.maybeChild(index)?.marks.find((m) => m.type.name === "link")?.attrs
      .href as string | undefined;
  let index = $pos.index();
  let url = urlOf(index);
  // At the end of a link the caret is in front of what comes after it.
  if (!url && $pos.textOffset === 0 && index > 0) {
    index -= 1;
    url = urlOf(index);
  }
  if (!url) return null;
  let first = index;
  while (first > 0 && urlOf(first - 1) === url) first -= 1;
  let end = index + 1;
  while (end < parent.childCount && urlOf(end) === url) end += 1;
  const at = (i: number) =>
    $pos.start() +
    parent.children.slice(0, i).reduce((size, n) => size + n.nodeSize, 0);
  return { from: at(first), to: at(end), url };
}

/** Opens the form for the selected text, or for the link the caret is in. False when
    there is neither, so that the key can mean something else. */
export function editLink(editor: Editor, at?: LinkAt): boolean {
  const { state } = editor;
  const { from, to, empty, $from } = state.selection;
  if ($from.parent.type.spec.code && !at) return false;
  const link = at ?? linkAt(state, from === to ? from : from + 1);
  if (!link && empty) return false;
  const range = link && (empty || at) ? link : { from, to };
  holdText(editor, range);
  linkState.set(editor, {
    editing: { url: link?.url ?? "" },
    hovered: null,
    pasted: null,
  });
  return true;
}

export function closeLinkForm(editor: Editor) {
  holdText(editor, null);
  linkState.set(editor, { editing: null });
}

/** Puts a link on a stretch of text, or takes it off with null. */
export function setLink(
  editor: Editor,
  { from, to }: Range,
  url: string | null,
) {
  const { tr, schema } = editor.state;
  // Or TipTap could link an address again right after someone took its link off.
  tr.setMeta("preventAutolink", true);
  tr.removeMark(from, to, schema.marks.link);
  if (url) tr.addMark(from, to, schema.marks.link.create({ href: url }));
  editor.view.dispatch(tr);
}
