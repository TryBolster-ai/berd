import { type Editor, Extension } from "@tiptap/core";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { colorOf, sayWhereIAm } from "../../screen/presence";
import { useOpenFile } from "../../screen/useOpenFile";
import type { FileVisitor } from "../../types";
import { type Place, placeOf, posOf } from "./places";

/* Often enough to follow someone, and few enough requests for a page that ten people
   have open. */
const SAY_EVERY_MS = 150;
const NAME_SHOWN_MS = 2_500;

const key = new PluginKey<DecorationSet>("carets");

const read = (visitor: FileVisitor): { a: Place; h: Place } | null => {
  if (!visitor.state) return null;
  try {
    return JSON.parse(visitor.state);
  } catch {
    return null;
  }
};

/** Where another person is in the page, or null when that is nowhere. */
export function positionOf(state: EditorState, visitor: FileVisitor) {
  const at = read(visitor);
  const anchor = at && posOf(state, at.a);
  const head = at && posOf(state, at.h);
  return anchor === null || head === null ? null : { anchor, head };
}

const nameOf = (id: string) =>
  useBolsterHqStore.getState().people.find((p) => p.id === id)?.name ??
  "Someone";

function caret(visitor: FileVisitor, movedAt: number, isBetween: boolean) {
  const el = document.createElement("span");
  el.className = isBetween ? "b-caret is-between" : "b-caret";
  el.style.setProperty("--caret", colorOf(visitor.userId));
  // Text around it is read out as if it was not there.
  el.setAttribute("aria-hidden", "true");
  const name = document.createElement("span");
  name.className = "b-caret-name";
  name.textContent = nameOf(visitor.userId).split(" ")[0];
  // The name goes away, so that it does not cover what they are writing.
  if (Date.now() - movedAt < NAME_SHOWN_MS) el.classList.add("is-moving");
  setTimeout(() => el.classList.remove("is-moving"), NAME_SHOWN_MS);
  el.append(name);
  return el;
}

const movedAt = new Map<string, { state: string | null; at: number }>();
const lastMove = ({ clientId, state }: FileVisitor) => {
  const known = movedAt.get(clientId);
  if (known?.state === state) return known.at;
  const at = Date.now();
  movedAt.set(clientId, { state, at });
  return at;
};

function draw(state: EditorState) {
  const out: Decoration[] = [];
  for (const visitor of useOpenFile.getState().visitors) {
    const at = positionOf(state, visitor);
    if (!at) continue;
    const { anchor, head } = at;
    const from = Math.min(anchor, head);
    // A picture or card has no line to put a caret in. It gets a frame, and only the
    // name stands above it, or everything below would move down for everyone.
    const isBetween = !state.doc.resolve(head).parent.isTextblock;
    const whole = isBetween ? state.doc.nodeAt(from) : null;
    const isWhole = whole?.isAtom && whole.nodeSize === Math.abs(head - anchor);
    out.push(
      Decoration.widget(
        isWhole ? from : head,
        () => caret(visitor, lastMove(visitor), isBetween),
        {
          key: `${visitor.clientId}:${visitor.state}`,
          side: isWhole ? -1 : 10,
          ignoreSelection: true,
        },
      ),
    );
    if (isWhole)
      out.push(
        Decoration.node(from, from + whole.nodeSize, {
          class: "b-caret-block",
          style: `--caret: ${colorOf(visitor.userId)}`,
        }),
      );
    else if (anchor !== head)
      out.push(
        Decoration.inline(from, Math.max(anchor, head), {
          class: "b-caret-selection",
          style: `--caret: ${colorOf(visitor.userId)}`,
        }),
      );
  }
  return DecorationSet.create(state.doc, out);
}

/** Shows where the others are, and shows them where this person is. */
export const Carets = Extension.create({
  name: "carets",
  addProseMirrorPlugins() {
    const editor = this.editor as Editor;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, shown, _before, state) => {
            if (tr.getMeta(key)) return draw(state);
            return tr.docChanged ? shown.map(tr.mapping, tr.doc) : shown;
          },
        },
        props: { decorations: (state) => key.getState(state) },
        view: (view) => {
          const redraw = () => {
            if (!view.isDestroyed)
              view.dispatch(view.state.tr.setMeta(key, true));
          };
          const stop = useOpenFile.subscribe((s, before) => {
            if (s.visitors !== before.visitors) redraw();
          });
          let timer: ReturnType<typeof setTimeout> | undefined;
          const say = () => {
            timer = undefined;
            if (view.isDestroyed) return;
            const { anchor, head } = view.state.selection;
            sayWhereIAm(
              editor.isFocused
                ? JSON.stringify({
                    a: placeOf(view.state, anchor),
                    h: placeOf(view.state, head),
                  })
                : null,
            );
          };
          const soon = () => {
            timer ??= setTimeout(say, SAY_EVERY_MS);
          };
          editor.on("focus", soon);
          editor.on("blur", soon);
          setTimeout(redraw);
          return {
            update: (_view, before) => {
              if (!before.selection.eq(view.state.selection)) soon();
            },
            destroy: () => {
              stop();
              clearTimeout(timer);
              editor.off("focus", soon);
              editor.off("blur", soon);
            },
          };
        },
      }),
    ];
  },
});
