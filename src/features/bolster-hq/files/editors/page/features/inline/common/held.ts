import { type Editor, Extension, type Range } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { type Place, placeOf, posOf } from "../../../places";

/* Text that stays chosen while someone fills in a small form about it, such as the
   address of a link. The caret is in the form then, and others may go on typing in
   the same paragraph, so the text is remembered by its places in the shared page. */

interface Held {
  from: Place;
  to: Place;
}
const key = new PluginKey<Held | null>("heldText");

export const HeldText = Extension.create({
  name: "heldText",
  addProseMirrorPlugins: () => [
    new Plugin<Held | null>({
      key,
      state: {
        init: () => null,
        apply(tr, held) {
          const said: Held | null | undefined = tr.getMeta(key);
          return said === undefined ? held : said;
        },
      },
      props: {
        decorations(state) {
          const held = key.getState(state);
          const from = held && posOf(state, held.from);
          const to = held && posOf(state, held.to);
          return from != null && to != null && to > from
            ? DecorationSet.create(state.doc, [
                Decoration.inline(from, to, { class: "b-held-text" }),
              ])
            : null;
        },
      },
    }),
  ],
});

export function holdText(editor: Editor, range: Range | null) {
  const { state, view } = editor;
  const held = range && {
    from: placeOf(state, range.from),
    to: placeOf(state, range.to),
  };
  if (!held && !key.getState(state)) return;
  view.dispatch(state.tr.setMeta(key, held));
}

/** Where the held text is now, or null when it is gone. */
export function heldRange(editor: Editor): Range | null {
  const held = key.getState(editor.state);
  const from = held ? posOf(editor.state, held.from) : null;
  const to = held ? posOf(editor.state, held.to) : null;
  return from !== null && to !== null && to >= from ? { from, to } : null;
}

/** Remembers one place while something loads. The answer is where it is by then. */
export function keepPlace(editor: Editor, pos: number): () => number | null {
  const place = placeOf(editor.state, pos);
  return () => (editor.isDestroyed ? null : posOf(editor.state, place));
}
