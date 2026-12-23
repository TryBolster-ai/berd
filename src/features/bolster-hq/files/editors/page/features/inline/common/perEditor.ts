import type { Editor } from "@tiptap/core";
import { createStore, type StoreApi, useStore } from "zustand";

/**
 * Something an editor's keys and plugins decide and its menus show, such as which
 * link is being changed. Each open page has its own, and it goes with the page.
 */
export function perEditor<T extends object>(initial: () => T) {
  const stores = new WeakMap<Editor, StoreApi<T>>();
  const of = (editor: Editor) => {
    let store = stores.get(editor);
    if (!store) {
      store = createStore<T>(initial);
      stores.set(editor, store);
    }
    return store;
  };
  return {
    get: (editor: Editor) => of(editor).getState(),
    set: (editor: Editor, change: Partial<T>) => of(editor).setState(change),
    use: <V>(editor: Editor, pick: (state: T) => V) =>
      useStore(of(editor), pick),
  };
}
