import type { Node } from "@tiptap/pm/model";
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { isToggle } from "../model/units";

/* Which toggles are open is each reader's own: opening one to read it must not open it
   for everyone. It is kept on this device and not in the page. */

const KEY = "bolster-hq:open-toggles:";
/** Enough for any page. What was opened first is forgotten first. */
const MOST = 500;

export interface OpenToggles {
  has: (id: string | null) => boolean;
  set: (id: string | null, open: boolean) => void;
  setAll: (ids: string[], open: boolean) => void;
  /** Called after every change. The result stops it. */
  watch: (tell: () => void) => () => void;
}

const read = (pageId: string): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY + pageId) ?? "[]");
    return Array.isArray(saved) ? saved.map(String) : [];
  } catch {
    return [];
  }
};

export function openToggles(pageId: string): OpenToggles {
  const open = new Set(read(pageId));
  const watchers = new Set<() => void>();
  const setAll = (ids: string[], isOpen: boolean) => {
    const changed = ids.filter((id) => open.has(id) !== isOpen);
    if (changed.length === 0) return;
    for (const id of changed) {
      if (isOpen) open.add(id);
      else open.delete(id);
    }
    try {
      const kept = [...open].slice(-MOST);
      if (kept.length) localStorage.setItem(KEY + pageId, JSON.stringify(kept));
      else localStorage.removeItem(KEY + pageId);
    } catch {
      // Without storage they are open for this visit only.
    }
    for (const tell of watchers) tell();
  };
  return {
    has: (id) => id !== null && open.has(id),
    set: (id, isOpen) => setAll(id ? [id] : [], isOpen),
    setAll,
    watch(tell) {
      watchers.add(tell);
      return () => watchers.delete(tell);
    },
  };
}

const key = new PluginKey<OpenToggles>("openToggles");

/** The toggles that hide a place in the page. */
export function closedAround(state: EditorState, pos: number): string[] {
  const $pos = state.doc.resolve(pos);
  const closed: string[] = [];
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name !== "detailsContent") continue;
    const toggle = $pos.node(d - 1);
    if (!isOpenIn(state)(toggle)) closed.push(toggle.attrs.blockId);
  }
  return closed;
}

/** Makes the open toggles known to keys and commands, which only have the state. */
export const openTogglesPlugin = (toggles: OpenToggles) =>
  new Plugin<OpenToggles>({
    key,
    state: { init: () => toggles, apply: (_tr, same) => same },
    view: () => ({
      // A caret in a closed toggle would be nowhere, for example after an undo or
      // when someone was sent to a comment in it.
      update(view, before) {
        if (view.state.selection.eq(before.selection)) return;
        for (const id of closedAround(view.state, view.state.selection.head))
          toggles.set(id, true);
      },
    }),
  });

export const togglesOf = (state: EditorState): OpenToggles | undefined =>
  key.getState(state);

/** Whether a toggle shows what is in it, for the one who is reading. */
export const isOpenIn = (state: EditorState) => (toggle: Node) =>
  togglesOf(state)?.has(toggle.attrs.blockId) ?? false;

/** Closes toggles. A caret inside one goes to its title, or it would be lost. */
export function closeToggles(
  state: EditorState,
  dispatch: (tr: Transaction) => void,
  ids: string[],
) {
  const { $head } = state.selection;
  const closing = new Set(ids);
  for (let d = 1; d <= $head.depth; d++) {
    const node = $head.node(d);
    if (!isToggle(node) || !closing.has(node.attrs.blockId)) continue;
    if ($head.index(d) === 0) break;
    const end = $head.start(d) + node.child(0).nodeSize - 1;
    dispatch(state.tr.setSelection(TextSelection.create(state.doc, end)));
    break;
  }
  togglesOf(state)?.setAll(ids, false);
}

/** Opens all of these, or closes them when all are open. */
export function flipToggles(
  state: EditorState,
  dispatch: (tr: Transaction) => void,
  toggles: Node[],
) {
  const open = togglesOf(state);
  const ids = toggles.flatMap(({ attrs }) => attrs.blockId ?? []);
  if (ids.some((id) => !open?.has(id))) open?.setAll(ids, true);
  else closeToggles(state, dispatch, ids);
}

export const flipAll: Command = (state, dispatch) => {
  const all: Node[] = [];
  state.doc.descendants((node) => {
    if (isToggle(node)) all.push(node);
    return !node.isTextblock;
  });
  if (dispatch) flipToggles(state, dispatch, all);
  return true;
};
