import { type Editor, Extension } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  openFileActions,
  useOpenFile,
} from "../../../../../screen/useOpenFile";
import { isPageAnchor, type Range, rangeOf } from "../../../places";

/** Text with a comment on it. */
export interface Commented extends Range {
  id: string;
}

/** What is to be marked, as places that hold while others type. */
export interface ToMark {
  threads: { id: string; anchor: unknown }[];
  /** The thread that is open in the panel. */
  active: string | null;
  /** Text someone is writing their first comment on right now. */
  writing: unknown;
}

interface Marked {
  asked: ToMark;
  found: Commented[];
  drawn: DecorationSet;
}

const NONE: Marked = {
  asked: { threads: [], active: null, writing: null },
  found: [],
  drawn: DecorationSet.empty,
};
const key = new PluginKey<Marked>("commentMarks");

function draw(state: EditorState, { from, to }: Range, name: string) {
  const out = [Decoration.inline(from, to, { class: name })];
  // A picture or a divider has no text to mark.
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isBlock && node.isAtom && pos >= from)
      out.push(Decoration.node(pos, pos + node.nodeSize, { class: name }));
  });
  return out;
}

function mark(state: EditorState, asked: ToMark): Marked {
  const at = (anchor: unknown) =>
    isPageAnchor(anchor) ? rangeOf(state, anchor) : null;
  const found = asked.threads.flatMap(({ id, anchor }) => {
    const range = at(anchor);
    return range ? [{ id, ...range }] : [];
  });
  const writing = at(asked.writing);
  return {
    asked,
    found,
    drawn: DecorationSet.create(state.doc, [
      ...found.flatMap((c) =>
        draw(
          state,
          c,
          c.id === asked.active ? "b-commented is-active" : "b-commented",
        ),
      ),
      ...(writing ? draw(state, writing, "b-commented is-active") : []),
    ]),
  };
}

export const commentedIn = (editor: Editor): Commented[] =>
  key.getState(editor.state)?.found ?? [];

export const markComments = (editor: Editor, asked: ToMark) =>
  editor.view.dispatch(editor.state.tr.setMeta(key, asked));

/** The comment on the shortest text at this place, when several overlap. */
export const commentAt = (found: Commented[], pos: number): Commented | null =>
  found
    .filter((c) => c.from <= pos && pos <= c.to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0] ?? null;

/**
 * Shows which text has comments, and opens them on a click.
 *
 * Only on this screen: nothing about a comment is saved in the page, so commenting is
 * no change to it, and somebody who may not change it can do it too.
 */
export const CommentMarks = Extension.create({
  name: "commentMarks",
  addProseMirrorPlugins: () => [
    new Plugin<Marked>({
      key,
      state: {
        init: () => NONE,
        apply(tr, marked, _before, state) {
          const asked = tr.getMeta(key) as ToMark | undefined;
          // What others type replaces whole blocks here, so the places are looked up
          // again. What is typed here only moves them.
          if (asked || isChangeOrigin(tr))
            return mark(state, asked ?? marked.asked);
          if (!tr.docChanged || marked === NONE) return marked;
          return {
            asked: marked.asked,
            found: marked.found
              .map((c) => ({
                id: c.id,
                from: tr.mapping.map(c.from, 1),
                to: tr.mapping.map(c.to, -1),
              }))
              .filter((c) => c.to > c.from),
            drawn: marked.drawn.map(tr.mapping, tr.doc),
          };
        },
      },
      props: {
        decorations: (state) => key.getState(state)?.drawn,
        handleClick(view, pos) {
          const hit = commentAt(key.getState(view.state)?.found ?? [], pos);
          if (hit) openThread(hit.id);
          else if (useOpenFile.getState().activeThread)
            openFileActions.showThread(null);
          return false;
        },
      },
    }),
  ],
});

export const openThread = (id: string) => {
  openFileActions.setPanel("comments");
  openFileActions.showThread(id);
};
