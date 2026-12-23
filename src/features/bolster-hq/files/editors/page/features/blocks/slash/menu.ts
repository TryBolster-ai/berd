import { type Editor, Extension } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { createStore } from "zustand/vanilla";
import { newUndoStep } from "../keys/step";
import type { OpenPage, SlashItem } from "../../types";
import { recentKeys, rememberKey, type SlashLine, slashLines } from "./lines";

/* The "/" menu while it is open. The text keeps the caret and the keys, and what is
   typed after the "/" is ordinary text until a line is chosen. */

export interface SlashState {
  /** Where the "/" is, or null when the menu is closed. */
  from: number | null;
  query: string;
  lines: SlashLine[];
  active: number;
}

const CLOSED: SlashState = { from: null, query: "", lines: [], active: 0 };
/** So many more letters after the last match, and it was no command. */
const GIVE_UP_AFTER = 3;

/** Where the menu is open. */
interface Spot {
  from: number;
  /** The plus wrote the "/" and not the person, so it goes when nothing is chosen. */
  isPut?: boolean;
}
const key = new PluginKey<Spot | null>("slashMenu");

/** At the start of a line or after a space, and never in code. */
export function canOpenAt(state: EditorState, pos: number): boolean {
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.isTextblock || $pos.parent.type.spec.code) return false;
  if ($pos.marks().some((m) => m.type.spec.code)) return false;
  const before = $pos.parent.textBetween(
    Math.max(0, $pos.parentOffset - 1),
    $pos.parentOffset,
    undefined,
    " ",
  );
  return before === "" || /\s/.test(before);
}

/** What was typed after the "/", or null when the caret left it. */
export function queryAt(state: EditorState, from: number): string | null {
  const { selection, doc } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  if (from >= selection.from || from >= doc.content.size) return null;
  const $from = doc.resolve(from);
  if (!$from.sameParent(selection.$from)) return null;
  const text = doc.textBetween(from, selection.from, undefined, "\ufffc");
  return text.startsWith("/") ? text.slice(1) : null;
}

export function slashMenu(
  page: OpenPage,
  editor: Editor,
  items: () => SlashItem[],
) {
  const store = createStore<SlashState>(() => CLOSED);
  let lastMatch = 0;

  const close = (view: EditorView) => {
    const tr = view.state.tr.setMeta(key, { spot: null });
    const spot = key.getState(view.state);
    if (spot?.isPut && queryAt(view.state, spot.from) === "")
      tr.delete(spot.from, spot.from + 1);
    view.dispatch(tr);
  };

  const look = (view: EditorView) => {
    const from = key.getState(view.state)?.from ?? null;
    const query = from === null ? null : queryAt(view.state, from);
    if (from === null || query === null) {
      lastMatch = 0;
      if (store.getState().from !== null) store.setState(CLOSED);
      return;
    }
    const before = store.getState();
    if (before.from !== null && before.query === query) {
      if (before.from !== from) store.setState({ from });
      return;
    }
    const lines = slashLines(items(), query, {
      recent: recentKeys(),
      onlyText: view.state.doc
        .resolve(from)
        .node(-1)
        .type.name.startsWith("table"),
    });
    if (lines.length > 0) lastMatch = query.length;
    else if (query.length - lastMatch >= GIVE_UP_AFTER) {
      close(view);
      return;
    }
    store.setState({ from, query, lines, active: 0 });
  };

  const choose = (line: SlashLine) => {
    const { from } = store.getState();
    if (from === null) return;
    const { view } = editor;
    newUndoStep(view.state);
    view.dispatch(
      view.state.tr
        .delete(from, view.state.selection.from)
        .setMeta(key, { spot: null }),
    );
    rememberKey(line.key);
    line.run(editor, page);
    editor.view.focus();
  };

  const move = (by: number) =>
    store.setState(({ active, lines }) => ({
      active: (active + by + lines.length) % Math.max(1, lines.length),
    }));

  const plugin = new Plugin<Spot | null>({
    key,
    state: {
      init: () => null,
      apply(tr, spot, _before, state) {
        const asked = tr.getMeta(key) as { spot: Spot | null } | undefined;
        if (asked) return asked.spot;
        if (!spot) return null;
        const now = isChangeOrigin(tr)
          ? // Someone else's change can replace this very block, so look again.
            slashBefore(state)
          : tr.mapping.map(spot.from, -1);
        return now !== null && queryAt(state, now) !== null
          ? { ...spot, from: now }
          : null;
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== "/" || !canOpenAt(view.state, from)) return false;
        view.dispatch(
          view.state.tr
            .insertText("/", from, to)
            .setMeta(key, { spot: { from } }),
        );
        return true;
      },
      handleKeyDown(view, event) {
        const { from, lines, active } = store.getState();
        if (from === null || event.isComposing) return false;
        if (event.metaKey || event.ctrlKey || event.altKey) return false;
        switch (event.key) {
          case "ArrowDown":
            move(1);
            return true;
          case "ArrowUp":
            move(-1);
            return true;
          case "Enter":
          case "Tab":
            if (!lines[active]) return false;
            choose(lines[active]);
            return true;
          case "Escape":
            close(view);
            return true;
          default:
            return false;
        }
      },
      // Screen readers read the chosen line out, although the text has the focus.
      attributes: (state): Record<string, string> =>
        key.getState(state)
          ? { "aria-controls": "b-slash", "aria-expanded": "true" }
          : {},
      handleDOMEvents: {
        blur(view) {
          if (store.getState().from !== null) close(view);
          return false;
        },
      },
    },
    view: () => ({ update: look }),
  });

  return {
    plugin,
    store,
    choose,
    close: () => {
      if (store.getState().from !== null) close(editor.view);
    },
    setActive: (active: number) => store.setState({ active }),
  };
}
export type SlashMenu = ReturnType<typeof slashMenu>;

/* The plugin and what draws the menu are made apart from each other. */
const menus = new WeakMap<Editor, SlashMenu>();
export const menuOf = (editor: Editor) => menus.get(editor);

export const Slash = Extension.create<{
  page: OpenPage | null;
  items: () => SlashItem[];
}>({
  name: "slashMenu",
  // While it is open it has the arrows and Enter, before lists and tables.
  priority: 1000,
  addOptions: () => ({ page: null, items: () => [] }),
  addKeyboardShortcuts() {
    // Notion's keys for a page in this page. All it does is start what "/page" starts.
    const newPage = () => {
      const { page, items } = this.options;
      const item = items().find(({ key }) => key === "page");
      if (!page || !item) return false;
      item.run(this.editor, page);
      return true;
    };
    return { "Mod-Alt-9": newPage, "Mod-Shift-9": newPage };
  },
  addProseMirrorPlugins() {
    const { page, items } = this.options;
    if (!page) return [];
    const menu = slashMenu(page, this.editor, items);
    menus.set(this.editor, menu);
    return [menu.plugin];
  },
});

/** The "/" before the caret. */
function slashBefore({ selection }: EditorState): number | null {
  const { $from } = selection;
  if (!$from.parent.isTextblock) return null;
  const before = $from.parent.textBetween(
    0,
    $from.parentOffset,
    undefined,
    "\ufffc",
  );
  const at = before.lastIndexOf("/");
  return at < 0 ? null : $from.start() + at;
}

/** Writes a "/" for someone who pressed the plus, which opens the menu. */
export function openSlash(view: EditorView) {
  const { from } = view.state.selection;
  view.dispatch(
    view.state.tr.insertText("/").setMeta(key, { spot: { from, isPut: true } }),
  );
}
