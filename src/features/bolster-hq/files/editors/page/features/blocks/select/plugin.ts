import { pageToMarkdown } from "@hq-shared/page/format.mjs";
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { type EditorState, Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { forElsewhere } from "../../inline/paste/copy";
import { caretAt } from "../model/lines";
import { endOf, unitAround } from "../model/units";
import { BlockSelection } from "./BlockSelection";
import { wholeUnits } from "./chosen";

/* What selected blocks look like, and what copying and clicking do to them. */

const lit = ({ doc, selection }: EditorState) =>
  selection instanceof BlockSelection
    ? DecorationSet.create(
        doc,
        selection.units.map((u) =>
          Decoration.node(u.pos, endOf(u), { class: "b-chosen" }),
        ),
      )
    : null;

/** Other programs get Markdown, so that a list is still a list there. */
const asText = (content: readonly Node[]) =>
  pageToMarkdown({
    type: "doc",
    content: content.flatMap((node) => forElsewhere(node.toJSON())),
  });

/** Which block was clicked, if blocks are selected and Shift is held. */
function clickMore(view: EditorView, event: MouseEvent): boolean {
  if (!event.shiftKey || event.button !== 0) return false;
  const { state } = view;
  const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!found) return false;
  const clicked = unitAround(state.doc.resolve(found.pos));
  if (!clicked) return false;
  const isSingle = event.metaKey || event.ctrlKey || event.altKey;
  const whole = wholeUnits(state);
  if (whole.length === 0 && !isSingle) return false;
  const now = state.selection;
  const { tr } = state;
  if (isSingle) {
    const has = whole.some((u) => u.pos === clicked.pos);
    const rest = whole.filter((u) => u.pos !== clicked.pos).map((u) => u.pos);
    const all = has ? rest : [...rest, clicked.pos].sort((a, b) => a - b);
    const next = BlockSelection.of(tr.doc, all, clicked.pos, clicked.pos);
    if (next) tr.setSelection(next);
    // The last one that is let go of leaves the caret in it.
    else tr.setSelection(caretAt(tr.doc, found.pos));
  } else {
    const tail = now instanceof BlockSelection ? now.tail : whole[0].pos;
    const next = BlockSelection.between(tr.doc, tail, clicked.pos);
    if (next) tr.setSelection(next);
  }
  view.dispatch(tr);
  return true;
}

export const SelectBlocks = Extension.create({
  name: "selectBlocks",
  // Whole blocks are copied as Markdown, before others only take their words.
  priority: 1100,
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        decorations: lit,
        clipboardTextSerializer: (slice, view) =>
          view.state.selection instanceof BlockSelection
            ? asText(slice.content.content)
            : "",
        handleDOMEvents: {
          mousedown(view, event) {
            if (!clickMore(view, event)) return false;
            event.preventDefault();
            view.focus();
            return true;
          },
          // Letters that are put together from several keys need a line to be in.
          compositionstart(view) {
            const { selection, tr } = view.state;
            if (selection instanceof BlockSelection)
              view.dispatch(tr.insertText(" ").deleteSelection());
            return false;
          },
        },
      },
    }),
  ],
});
