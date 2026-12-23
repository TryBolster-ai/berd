import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { OpenPage } from "../types";

/* What is open around the blocks of one page. Everything is remembered by the id of its
   block, so it stays with it while others write above. */

export interface BlocksUi {
  /** The menu of the selected blocks, hanging at this one. */
  menuAt: string | null;
  /** A choice for one block: a callout's icon or the language of code. */
  picking: { what: "icon" | "language"; id: string } | null;
  /** The block whose menu or choice was open when the present press began. */
  pressed: string | null;
}

const stores = new WeakMap<OpenPage, StoreApi<BlocksUi>>();

export function uiOf(page: OpenPage): StoreApi<BlocksUi> {
  let store = stores.get(page);
  if (!store) {
    store = createStore<BlocksUi>(() => ({
      menuAt: null,
      picking: null,
      pressed: null,
    }));
    stores.set(page, store);
  }
  return store;
}

/** Opens the choice of a button in a block. A second press only closes it, which the
    press itself did already. */
export function pickFor(page: OpenPage, what: "icon" | "language", id: string) {
  const ui = uiOf(page);
  if (ui.getState().pressed !== id) ui.setState({ picking: { what, id } });
}

/** Menus close when a press begins outside them. This remembers what was open then, for
    the click that ends the same press on the button that opened it. */
export function usePressed(ui: StoreApi<BlocksUi>, open: string | null) {
  useEffect(() => {
    if (!open) return;
    const down = () => {
      ui.setState({ pressed: open });
      const forget = () => setTimeout(() => ui.setState({ pressed: null }));
      window.addEventListener("pointerup", forget, { once: true });
      // A finger that starts to scroll.
      window.addEventListener("pointercancel", forget, { once: true });
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [ui, open]);
}

/** Whether there is a mouse. Without one there is nothing to hover with. */
export const hasHover = () => window.matchMedia("(hover: hover)").matches;

/** Where the focus goes in a menu with a search field. With a finger it does not go to
    the field, because the keyboard would cover what can be chosen. */
export const focusMenu = (
  field: HTMLElement | null,
  menu: HTMLElement | null,
) => (hasHover() ? field : menu)?.focus({ preventScroll: true });

/** The element of a block on the screen. */
export const elementOf = (editor: Editor, id: string) =>
  editor.isDestroyed
    ? null
    : editor.view.dom.querySelector<HTMLElement>(
        `[data-blockid="${CSS.escape(id)}"]`,
      );
