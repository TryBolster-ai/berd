import { type Editor, Extension } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  type Found,
  findAll,
  MOST_FOUND,
  nextFrom,
} from "@/features/bolster-hq/files/editors/text/finding";
import { newUndoStep } from "../../blocks/keys/step";
import { moved } from "../common/moved";
import { perEditor } from "../common/perEditor";

/* Finding words in a page. The browser's own search sees only what is on the screen,
   so nothing in a closed toggle, and it cannot replace. */

interface Finding {
  words: string;
  found: Found[];
  /** The one they are at. -1 when there is none. */
  at: number;
  marks: DecorationSet;
}
const NOTHING: Finding = {
  words: "",
  found: [],
  at: -1,
  marks: DecorationSet.empty,
};
const key = new PluginKey<Finding>("pageFind");

export const findBar = perEditor(() => ({ open: false }));

/** Every place with these words, also where a part of them is bold or a link. */
export function findInPage(
  doc: ProseMirrorNode,
  words: string,
  most = MOST_FOUND,
): Found[] {
  const found: Found[] = [];
  if (!words) return found;
  doc.descendants((node, pos) => {
    if (found.length >= most) return false;
    if (!node.isTextblock) return true;
    // One letter for each mention or picture, so that places stay right.
    const text = node.textBetween(0, node.content.size, "", "\ufffc");
    for (const { from, to } of findAll(text, words))
      found.push({ from: pos + 1 + from, to: pos + 1 + to });
    return false;
  });
  return found;
}

function show(doc: ProseMirrorNode, words: string, near: number): Finding {
  const found = findInPage(doc, words);
  const at = nextFrom(found, near);
  return { words, found, at, marks: marksFor(doc, found, at) };
}

const marksFor = (doc: ProseMirrorNode, found: Found[], at: number) =>
  DecorationSet.create(
    doc,
    found.map(({ from, to }, i) =>
      Decoration.inline(from, to, {
        class: i === at ? "b-found is-current" : "b-found",
      }),
    ),
  );

export const Find = Extension.create({
  name: "pageFind",
  addProseMirrorPlugins: () => [
    new Plugin<Finding>({
      key,
      state: {
        init: () => NOTHING,
        apply(tr, now, _before, { doc }) {
          const said: { words: string } | { at: number } | undefined =
            tr.getMeta(key);
          if (said && "words" in said)
            return said.words
              ? show(
                  doc,
                  said.words,
                  now.found[now.at]?.from ?? tr.selection.from,
                )
              : NOTHING;
          if (said)
            return {
              ...now,
              at: said.at,
              marks: marksFor(doc, now.found, said.at),
            };
          if (!tr.docChanged || !now.words) return now;
          // Others may be typing before it, and it stays at the same words.
          const was = now.found[now.at]?.from ?? 0;
          return show(
            doc,
            now.words,
            isChangeOrigin(tr)
              ? moved(tr.before, doc, was)
              : tr.mapping.map(was),
          );
        },
      },
      props: { decorations: (state) => key.getState(state)?.marks },
    }),
  ],
});

export const findingIn = (editor: Editor): Finding =>
  key.getState(editor.state) ?? NOTHING;

const say = (editor: Editor, meta: { words: string } | { at: number }) =>
  editor.view.dispatch(editor.state.tr.setMeta(key, meta));

/** Goes to the place they are at. The caret goes along, which opens closed toggles. */
function reveal(editor: Editor) {
  const { found, at } = findingIn(editor);
  const place = found[at];
  if (!place) return;
  const { tr } = editor.state;
  editor.view.dispatch(
    tr.setSelection(TextSelection.create(tr.doc, place.from)),
  );
  const mark = editor.view.dom.querySelector(".b-found.is-current");
  mark?.scrollIntoView?.({ block: "center" });
}

export function lookFor(editor: Editor, words: string) {
  say(editor, { words });
  reveal(editor);
}

export function step(editor: Editor, by: 1 | -1) {
  const { found, at } = findingIn(editor);
  if (found.length === 0) return;
  say(editor, { at: (at + by + found.length) % found.length });
  reveal(editor);
}

/** Replaces the one they are at and goes to the next. The new words look like the old. */
export function replaceOne(editor: Editor, other: string) {
  const { found, at } = findingIn(editor);
  const place = found[at];
  if (!place) return;
  const { tr } = editor.state;
  const end = place.from + other.length;
  newUndoStep(editor.state);
  editor.view.dispatch(tr.insertText(other, place.from, place.to));
  // Not the same place again when the new words hold the old ones.
  const next = nextFrom(findingIn(editor).found, end);
  if (next >= 0) say(editor, { at: next });
  reveal(editor);
}

/** One change, so that one undo brings all of them back. Also the ones after the first
    few thousand, which are not counted or lit up. */
export function replaceEach(editor: Editor, other: string) {
  const { tr, doc } = editor.state;
  const { words } = findingIn(editor);
  const all = findInPage(doc, words, Number.POSITIVE_INFINITY);
  for (const { from, to } of all.reverse()) tr.insertText(other, from, to);
  newUndoStep(editor.state);
  editor.view.dispatch(tr);
  newUndoStep(editor.state);
}

export function openFind(editor: Editor) {
  const { from, to, $from, $to } = editor.state.selection;
  const chosen = $from.sameParent($to)
    ? editor.state.doc.textBetween(from, to)
    : "";
  findBar.set(editor, { open: true });
  if (chosen) lookFor(editor, chosen);
}

/** Leaves them at the words they found, ready to type over them. */
export function closeFind(editor: Editor) {
  const { found, at } = findingIn(editor);
  const place = found[at];
  findBar.set(editor, { open: false });
  say(editor, { words: "" });
  if (place) editor.commands.setTextSelection(place);
  editor.view.focus();
}
