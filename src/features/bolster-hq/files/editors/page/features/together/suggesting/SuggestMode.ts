import { Extension } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import type { Mark } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { toast } from "sonner";
import { useBolsterHqStore } from "../../../../../../store/useBolsterHqStore";
import type { OpenPage } from "../../types";
import { settledSlice } from "./copies";
import { mayOnlySuggest, modeOf } from "./mode";
import { type By, newSuggestionId, pieceOf } from "./piece";
import { asSuggestion } from "./suggestion";
import { keepsPage } from "./withdrawn";

/** On a transaction that has to be carried out as it is, such as accepting. */
export const AS_IS = "not a suggestion";

/** An idea ends when the person goes to another place. */
class Idea {
  private id = newSuggestionId();
  private used = false;
  now(): By {
    return { id: this.id, user: useBolsterHqStore.getState().currentUserId };
  }
  use() {
    this.used = true;
  }
  moveOn() {
    if (!this.used) return;
    this.id = newSuggestionId();
    this.used = false;
  }
}

/** What is done here, and not by others or by accepting. */
const isOwn = (tr: Transaction) =>
  tr.docChanged && !isChangeOrigin(tr) && !tr.getMeta(AS_IS);
/** What the page does by itself, such as giving blocks their ids. */
const isByItself = (tr: Transaction) => tr.getMeta("addToHistory") === false;

const onlyViewing = () =>
  toast("You are viewing this page. Choose Editing to change it", {
    id: "only-viewing",
  });

/**
 * While someone is suggesting, everything they do in the page becomes a suggestion,
 * whichever button, key or menu they did it with. While they are viewing it, nothing
 * they do changes it: a file dropped on it, say, or a button that is still there.
 */
export const SuggestMode = (page: OpenPage) => {
  const idea = new Idea();
  let dragging = false;
  return Extension.create({
    name: "suggestMode",
    dispatchTransaction({ transaction, next }) {
      if (transaction.selectionSet && !transaction.docChanged) idea.moveOn();
      const mode = isOwn(transaction) ? modeOf(page) : null;
      if (mode === "viewing" && !isByItself(transaction)) {
        onlyViewing();
        return;
      }
      if (mode !== "suggesting") {
        next(transaction);
        return;
      }
      idea.use();
      const { state } = this.editor;
      next(asSuggestion(transaction, state, idea.now(), !mayOnlySuggest(page)));
    },

    addProseMirrorPlugins: () => [
      new Plugin({
        key: new PluginKey("suggestMode"),
        appendTransaction: (_trs, _before, state) =>
          page.readOnly
            ? null
            : modeOf(page) === "suggesting"
              ? readyToSuggest(state, idea.now())
              : readyToWrite(state),
        // The last word. Something this page can do that no suggestion can say is
        // not done, instead of being refused by HQ with everything after it.
        filterTransaction: (tr, state) =>
          !tr.docChanged ||
          !mayOnlySuggest(page) ||
          isChangeOrigin(tr) ||
          keepsPage(state.doc, tr.doc, idea.now().user),
        props: {
          handleKeyDown: (view, event) => {
            if (modeOf(page) === "suggesting") skipStruck(view, event);
            return false;
          },
          // A copy says what the page will say. A block that is dragged elsewhere in
          // it keeps what is suggested there.
          transformCopied: (slice) => (dragging ? slice : settledSlice(slice)),
          handleDOMEvents: {
            dragstart: () => {
              dragging = true;
              setTimeout(() => {
                dragging = false;
              });
              return false;
            },
          },
        },
      }),
    ],
  });
};

const withoutPieces = (marks: readonly Mark[]) =>
  marks.filter(
    (m) => m.type.name !== "insertion" && m.type.name !== "deletion",
  );

/** The next letter is marked as suggested before it is typed. Marking it afterwards
    draws the word again, which breaks typing Chinese or Japanese. */
function readyToSuggest(state: EditorState, by: By): Transaction | null {
  const { $from, empty } = state.selection;
  const { insertion } = state.schema.marks;
  if (!empty || !$from.parent.type.allowsMarkType(insertion)) return null;
  const marks = state.storedMarks ?? $from.marks();
  if (marks.some((m) => m.type === insertion && m.attrs.user === by.user))
    return null;
  const near = [$from.nodeBefore, $from.nodeAfter, $from.parent]
    .map((node) => node && pieceOf(node))
    .find((piece) => piece?.user === by.user);
  return state.tr.setStoredMarks(
    insertion
      .create(near ? { id: near.id, user: near.user } : by)
      .addToSet(withoutPieces(marks)),
  );
}

/** What an editor types beside a suggestion, or in words that are struck out, is their
    own text. Only inside something that was suggested it becomes part of that. */
function readyToWrite(state: EditorState): Transaction | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock) return null;
  const marks = state.storedMarks ?? $from.marks();
  const mark = marks.find((m) => !withoutPieces([m]).length);
  const inside =
    mark?.type.name === "insertion" &&
    $from.nodeAfter &&
    mark.isInSet($from.nodeAfter.marks) &&
    $from.nodeBefore &&
    mark.isInSet($from.nodeBefore.marks);
  return !mark || inside ? null : state.tr.setStoredMarks(withoutPieces(marks));
}

/** Backspace and Delete go past what is struck out already, to the next letter that
    is still there. */
function skipStruck(view: EditorView, event: KeyboardEvent) {
  const back = event.key === "Backspace";
  if (!back && event.key !== "Delete") return;
  const { selection, doc } = view.state;
  if (!(selection instanceof TextSelection) || !selection.empty) return;
  let $pos = selection.$from;
  for (;;) {
    const node = back ? $pos.nodeBefore : $pos.nodeAfter;
    if (!node || pieceOf(node)?.kind !== "deletion") break;
    $pos = doc.resolve($pos.pos + (back ? -1 : 1) * node.nodeSize);
  }
  if ($pos.pos !== selection.from)
    view.dispatch(view.state.tr.setSelection(new TextSelection($pos)));
}
