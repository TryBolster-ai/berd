import { type Editor, Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/* A mention brings its own space, to go on writing right away. Who types a space from
   habit gets no second one, and a comma or a full stop takes its place, as on a
   phone. */

const key = new PluginKey<number | null>("afterSpace");

/** Call it once the space is in the text and the caret behind it. */
export const ownSpace = (editor: Editor) =>
  editor.view.dispatch(
    editor.state.tr.setMeta(key, editor.state.selection.from),
  );

export const AfterSpace = Extension.create({
  name: "afterSpace",
  addProseMirrorPlugins: () => [
    new Plugin<number | null>({
      key,
      state: {
        init: () => null,
        apply(tr, at) {
          const said: number | null | undefined = tr.getMeta(key);
          if (said !== undefined) return said;
          if (at === null) return null;
          // The place stays before what is typed there, so that it ends with the first
          // letter. The next space is their own again.
          const now = tr.mapping.map(at, -1);
          return tr.selection.empty && tr.selection.from === now ? now : null;
        },
      },
      props: {
        handleTextInput(view, from, to, text) {
          if (key.getState(view.state) !== from || from !== to) return false;
          const { tr } = view.state;
          if (text === " ") view.dispatch(tr.setMeta(key, null));
          else if (/^[,.;:!?)]$/.test(text))
            view.dispatch(
              tr.insertText(text, from - 1, from).setMeta(key, null),
            );
          else return false;
          return true;
        },
      },
    }),
  ],
});
