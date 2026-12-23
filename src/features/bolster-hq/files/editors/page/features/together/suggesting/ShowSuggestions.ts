import { type Editor, Extension } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import type { Node } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  Selection,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { newUndoStep } from "../../blocks/keys/step";
import type { OpenPage } from "../../types";
import { type Change, changeAt, changesIn } from "./changes";
import { looksOfBlock } from "./looks";
import { modeOf } from "./mode";
import { pieceOf } from "./piece";
import { AS_IS } from "./SuggestMode";
import { settle } from "./settle";

interface Shown {
  changes: Change[];
  /** The one with its card open. */
  active: Change | null;
  drawn: DecorationSet;
}
const key = new PluginKey<Shown>("showSuggestions");

export const suggestionsIn = (editor: Editor): Shown =>
  key.getState(editor.state) ?? {
    changes: [],
    active: null,
    drawn: DecorationSet.empty,
  };

const show = (doc: Node, changes: Change[], active: Change | null): Shown => {
  const drawn: Decoration[] = [];
  if (changes.length > 0)
    doc.descendants((node, pos) => {
      const piece = !node.isText && pieceOf(node);
      if (piece)
        drawn.push(
          Decoration.node(pos, pos + node.nodeSize, looksOfBlock(piece)),
        );
      return !node.isTextblock || !node.isLeaf;
    });
  if (active)
    drawn.push(
      Decoration.inline(active.from, active.to, { class: "is-active" }),
    );
  return { changes, active, drawn: DecorationSet.create(doc, drawn) };
};

/** The same place after a change to the page, or null when it was settled. */
const stillThere = (
  before: Change[],
  after: Change[],
  was: Change,
  tr: Transaction,
) => {
  const alike = (c: Change) => c.id === was.id && c.user === was.user;
  const now = after.filter(alike);
  const then = before.filter(alike);
  // Someone else's typing replaces the whole block it is in, so where things were in
  // that block says nothing any more.
  if (now.length === then.length) return now[then.indexOf(was)] ?? null;
  const from = tr.mapping.map(was.from, -1);
  const to = tr.mapping.map(was.to, 1);
  return now.find((c) => c.from < to && c.to > from) ?? null;
};

/** Opens the card of a suggestion, or closes it. */
export const chooseSuggestion = (editor: Editor, change: Change | null) => {
  const tr = editor.state.tr.setMeta(key, { active: change });
  if (change)
    tr.setSelection(
      Selection.near(tr.doc.resolve(change.to), -1),
    ).scrollIntoView();
  editor.view.dispatch(tr);
};

/**
 * Accepts or rejects suggestions, as one step that can be undone.
 *
 * @param which one place, everything of one idea, or everything in the page
 */
export function settleSuggestions(
  editor: Editor,
  accept: boolean,
  which: Change | { id: string } | "all",
) {
  const tr = editor.state.tr.setMeta(AS_IS, true);
  settle(tr, accept, (piece, pos) => {
    if (which === "all") return true;
    if (piece.id !== which.id) return false;
    return !("from" in which) || (pos >= which.from && pos < which.to);
  });
  if (!tr.docChanged) return;
  // Alone, or going through several with the keyboard would be one thing to undo.
  newUndoStep(editor.state);
  editor.view.dispatch(tr);
  newUndoStep(editor.state);
}

/** Marks what is suggested in the page, and knows which one is being looked at. */
export const ShowSuggestions = (page: OpenPage) =>
  Extension.create({
    name: "showSuggestions",
    addProseMirrorPlugins() {
      const editor = this.editor as Editor;
      return [
        new Plugin<Shown>({
          key,
          state: {
            init: (_config, { doc }) => show(doc, changesIn(doc), null),
            apply(tr, shown, _before, state) {
              const asked = tr.getMeta(key) as
                | { active: Change | null }
                | undefined;
              if (!asked && !tr.docChanged && !tr.selectionSet) return shown;
              const changes = tr.docChanged ? changesIn(tr.doc) : shown.changes;
              const active = asked
                ? asked.active
                : shown.active && staysOpen(tr, state, shown.active)
                  ? stillThere(shown.changes, changes, shown.active, tr)
                  : null;
              if (!tr.docChanged && active === shown.active) return shown;
              return changes.length === 0 && shown.changes.length === 0
                ? shown
                : show(tr.doc, changes, active);
            },
          },
          props: {
            decorations: (state) => key.getState(state)?.drawn,
            attributes: () => ({ "data-mode": modeOf(page) }),
            // Not whenever the caret comes by: a card that opens while someone types
            // or moves with the arrows is in the way.
            handleClick: (view, pos) => {
              if (modeOf(page) === "viewing") return false;
              const { changes, active } = suggestionsIn(editor);
              const hit = changeAt(changes, pos);
              if (hit !== active)
                view.dispatch(view.state.tr.setMeta(key, { active: hit }));
              return false;
            },
          },
        }),
      ];
    },
  });

/** Someone else's typing closes nothing. Going elsewhere, or going on writing, does. */
const staysOpen = (tr: Transaction, state: EditorState, active: Change) =>
  isChangeOrigin(tr) ||
  (!tr.docChanged &&
    state.selection.from >= active.from &&
    state.selection.to <= active.to);
