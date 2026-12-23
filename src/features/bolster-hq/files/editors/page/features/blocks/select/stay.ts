import { Extension } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import type { ResolvedPos } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import { idsOf } from "../model/units";
import { BlockSelection } from "./BlockSelection";
import { selectIds } from "./chosen";
import { findSpot, spotOf } from "./keep";
import {
  NOTHING,
  putLettersBack,
  textOf,
  type Typed,
  typedAfter,
} from "./letters";

/* Someone else can turn the block with the caret into a list, move it or cut it in two.
   That makes its words anew in the shared page. Yjs then only knows that the letters
   around the caret are gone and puts it in another block, where the rest of a sentence
   would be typed. Here the caret goes along with its words. */

/** Where a place is now, or null when Yjs is right about it. */
function placeNow($was: ResolvedPos, $now: ResolvedPos): number | null {
  // Between blocks, as in a page that has only a card in it.
  if ($was.depth === 0) return null;
  const doc = $now.node(0);
  const spot = spotOf($was);
  const words = textOf($was.parent);
  const kept = findSpot(doc, spot);
  if (kept !== null) {
    const $kept = doc.resolve(kept);
    const cut = $kept.parentOffset;
    if (cut < spot.offset) {
      // Its end is in the next line, if that is what happened to it.
      const next = Selection.findFrom(doc.resolve($kept.after()), 1, true);
      if (next && textOf(next.$from.parent).startsWith(words.slice(cut)))
        return next.from + spot.offset - cut;
    }
    return $kept.sameParent($now) ? null : kept;
  }
  // The block is gone. Its words may have been joined to the line above.
  const top = $was.node(0).resolve($was.before());
  const above = Selection.findFrom(top, -1, true);
  const end =
    above && findSpot(doc, { ...spotOf(above.$head), offset: Infinity });
  if (end === null || !textOf(doc.resolve(end).parent).endsWith(words))
    return null;
  return end - words.length + spot.offset;
}

const isOthers = (tr: Transaction) =>
  isChangeOrigin(tr) && !tr.getMeta(ySyncPluginKey).isUndoRedoOperation;

const typedKey = new PluginKey<Typed>("lettersTyped");

/** Not for undo, which goes back to where the change was on purpose. */
export const StayInBlock = Extension.create({
  name: "stayInBlock",
  addProseMirrorPlugins() {
    /** After this change, because Yjs does not see what is changed during it. */
    const lookForLetters = ($was: ResolvedPos) =>
      queueMicrotask(() => {
        const { editor } = this;
        if (editor.isDestroyed || !editor.isEditable) return;
        if (editor.view.composing) return;
        const { tr } = editor.state;
        const typed = typedKey.getState(editor.state) ?? NOTHING;
        if (putLettersBack(tr, $was, typed)) editor.view.dispatch(tr);
      });
    return [
      new Plugin<Typed>({
        key: typedKey,
        state: {
          init: () => NOTHING,
          apply(tr, typed, before) {
            if (isChangeOrigin(tr) || tr.getMeta("appendedTransaction"))
              return typed;
            if (!tr.docChanged) return tr.selectionSet ? NOTHING : typed;
            return typedAfter(
              typed,
              before.selection.$head,
              tr.selection.$head,
            );
          },
        },
        appendTransaction(changes, { selection: before }, { tr, selection }) {
          if (!changes.some(isOthers)) return null;
          if (before instanceof BlockSelection) {
            const ids = idsOf(before.units);
            const isSame =
              selection instanceof BlockSelection &&
              idsOf(selection.units).join() === ids.join();
            if (!isSame) selectIds(tr, ids);
          } else if (before instanceof TextSelection) {
            if (before.empty && before.$head.depth > 0)
              lookForLetters(before.$head);
            const anchor = placeNow(before.$anchor, selection.$anchor);
            const head = placeNow(before.$head, selection.$head);
            if (anchor !== null || head !== null)
              tr.setSelection(
                TextSelection.between(
                  tr.doc.resolve(anchor ?? selection.anchor),
                  tr.doc.resolve(head ?? selection.head),
                ),
              );
          }
          return tr.selectionSet ? tr : null;
        },
      }),
    ];
  },
});
