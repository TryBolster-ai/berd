import { type Editor, Extension, type Range } from "@tiptap/core";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import type { OpenPage } from "../../types";
import { perEditor } from "../common/perEditor";
import type { SuggestSource, Suggestion } from "./types";

/* The lists that open while typing "@", "[[", "+" and ":".
 *
 * TipTap has a plugin for this, but it goes by the text before the caret, so going back
 * to any old "@" opened its list. This one opens only when the character is typed. */

interface Open {
  source: SuggestSource;
  from: number;
  query: string;
}

const key = new PluginKey<Open | null>("pageSuggest");

interface Shown {
  items: Suggestion[];
  /** The line Enter picks. -1 while only something new could be made. */
  active: number;
}
const nothing = (): Shown => ({ items: [], active: -1 });
const shown = perEditor<Shown>(nothing);

/** The longest name anyone looks for. After that it is a sentence. */
const LONGEST = 60;
export const LIST_ID = "b-page-suggestions";

const firstPick = (items: Suggestion[], { isMeant }: SuggestSource) =>
  items.findIndex((i) => isMeant || !i.makes);

/** What was typed since the list opened, or null when that is over. */
function queryOf(state: EditorState, { source, from }: Open): string | null {
  const { $head, empty, head } = state.selection;
  const start = from + source.trigger.length;
  if (!empty || head < start || from < $head.start()) return null;
  const text = state.doc.textBetween(from, head, "\n", "\n");
  if (!text.startsWith(source.trigger)) return null;
  const query = text.slice(source.trigger.length);
  const isOver =
    query.length > LONGEST ||
    query.includes("\n") ||
    (source.spaces ? /^\s|\s\s/ : /\s/).test(query);
  return isOver ? null : query;
}

export const Suggest = Extension.create<{
  page: OpenPage | null;
  sources: SuggestSource[];
}>({
  name: "pageSuggest",
  // Before the keys of lists and tables, which use Enter, Tab and the arrows too.
  priority: 1000,
  addOptions: () => ({ page: null, sources: [] }),
  addProseMirrorPlugins() {
    const { editor } = this;
    const { page, sources } = this.options;
    if (!page) return [];
    let asked = 0;

    const look = async (open: Open) => {
      asked += 1;
      const mine = asked;
      const { source, query } = open;
      const items =
        query.length < (source.least ?? 0)
          ? []
          : await source.find(query, page);
      if (mine !== asked || editor.isDestroyed) return;
      const now = key.getState(editor.state);
      if (!now) return;
      const active = firstPick(items, source);
      const isSentence = /\s/.test(query) && active < 0;
      if (isSentence) return close(editor);
      shown.set(editor, { items, active });
    };

    return [
      new Plugin<Open | null>({
        key,
        state: {
          init: () => null,
          apply(tr, open, before, after) {
            const said: Open | null | undefined = tr.getMeta(key);
            if (said !== undefined) return said;
            if (!open) return null;
            // Someone else's change redraws the whole block around the caret, so the
            // place is found again from the caret, which Yjs puts back.
            const from = isChangeOrigin(tr)
              ? after.selection.head - (before.selection.head - open.from)
              : tr.mapping.map(open.from, 1);
            if (from < 1) return null;
            const query = queryOf(after, { ...open, from });
            return query === null ? null : { ...open, from, query };
          },
        },
        view: () => ({
          update(view, before) {
            const open = key.getState(view.state);
            const last = key.getState(before);
            if (open === last) return;
            if (!open) {
              asked += 1;
              shown.set(editor, nothing());
              return;
            }
            const exact =
              open.query !== last?.query &&
              open.source.exact?.(open.query, page);
            if (exact) exact.run(editor, rangeOf(open));
            else if (open.query !== last?.query || open.source !== last.source)
              void look(open);
          },
        }),
        props: {
          handleTextInput(view, from, to, text) {
            const { $from } = view.state.selection;
            if ($from.parent.type.spec.code) return false;
            if ($from.marks().some((m) => m.type.name === "code")) return false;
            const line = $from.parent.textBetween(
              0,
              from - $from.start(),
              "\n",
              "\ufffc",
            );
            const typed = line + text;
            const source = sources.find(
              ({ trigger, after }) =>
                typed.endsWith(trigger) &&
                text === trigger.slice(-1) &&
                after(typed.slice(0, -trigger.length).slice(-1)),
            );
            if (!source || key.getState(view.state)?.source === source)
              return false;
            const { tr } = view.state;
            tr.insertText(text, from, to);
            const start = from + text.length - source.trigger.length;
            tr.setMeta(key, { source, from: start, query: "" });
            view.dispatch(tr.scrollIntoView());
            return true;
          },
          handleKeyDown(view, event) {
            const open = key.getState(view.state);
            if (!open || event.isComposing) return false;
            if (event.key === "Escape") {
              close(editor);
              return true;
            }
            const { items, active } = shown.get(editor);
            if (items.length === 0) return false;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              const step = event.key === "ArrowDown" ? 1 : -1;
              const from = active < 0 && step < 0 ? 0 : active;
              shown.set(editor, {
                active: (from + step + items.length) % items.length,
              });
              return true;
            }
            const picks =
              event.key === "Enter" || (event.key === "Tab" && !event.shiftKey);
            if (!picks || event.metaKey || event.ctrlKey || active < 0)
              return false;
            pick(editor, active);
            return true;
          },
          // Screen readers follow the list while the caret stays in the text.
          attributes: (state): Record<string, string> =>
            key.getState(state)
              ? { "aria-controls": LIST_ID, "aria-autocomplete": "list" }
              : {},
          handleDOMEvents: {
            blur: () => {
              if (key.getState(editor.state)) close(editor);
              return false;
            },
          },
        },
      }),
    ];
  },
});

const rangeOf = ({ from, source, query }: Open): Range => ({
  from,
  to: from + source.trigger.length + query.length,
});

const close = (editor: Editor) =>
  editor.view.dispatch(editor.state.tr.setMeta(key, null));

export function pick(editor: Editor, index: number) {
  const open = key.getState(editor.state);
  const item = shown.get(editor).items[index];
  if (!open || !item) return;
  const range = rangeOf(open);
  close(editor);
  item.run(editor, range);
}

/** Types the character for them, as a line of the "/" menu does. */
export function startSuggest(editor: Editor, trigger: string) {
  editor.commands.focus();
  const { view } = editor;
  const { from, to } = view.state.selection;
  const taken = view.someProp("handleTextInput", (handle) =>
    handle(view, from, to, trigger, () => view.state.tr),
  );
  if (!taken) view.dispatch(view.state.tr.insertText(trigger, from, to));
}

export const useSuggestions = (editor: Editor) => {
  const { items, active } = shown.use(editor, (s) => s);
  return {
    items,
    active,
    label: key.getState(editor.state)?.source.label ?? "",
    from: () => key.getState(editor.state)?.from ?? null,
    close: () => key.getState(editor.state) && close(editor),
    setActive: (index: number) => shown.set(editor, { active: index }),
  };
};
