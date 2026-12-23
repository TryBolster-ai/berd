import { type RefObject, useEffect } from "react";
import { openFileActions, useOpenFile } from "../../screen/useOpenFile";
import { peekActions } from "./usePeek";

/**
 * Escape closes the row that is open beside a view, wherever the focus is, and the keys
 * then go on where the row was opened from.
 *
 * In the text of the row the first Escape selects the block, as in every page. From
 * there the next one leaves, where a page by itself would go back to writing. With the
 * keys in the comments, the history or the agent, or with an earlier version on screen,
 * the first one closes that and the row stays: it used to close all of it at once.
 */
export function useLeavePeek(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const isInPanel = (e: KeyboardEvent) =>
      e.target instanceof Element && e.target.closest("[data-file-panel]");
    const close = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isInPanel(e) && !useOpenFile.getState().version)
        return peekActions.close();
      openFileActions.setPanel(null);
      panel.current?.focus();
    };
    const beforeText = (e: KeyboardEvent) => {
      const isInText =
        panel.current?.contains(e.target as Element) && !isInPanel(e);
      if (
        e.key === "Escape" &&
        isInText &&
        panel.current?.querySelector(".b-chosen")
      )
        close(e);
    };
    // Menus and fields that had something to close themselves have used up the key.
    const press = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close(e);
    };
    window.addEventListener("keydown", beforeText, { capture: true });
    window.addEventListener("keydown", press);
    return () => {
      window.removeEventListener("keydown", beforeText, { capture: true });
      window.removeEventListener("keydown", press);
    };
  }, [panel]);

  useEffect(() => {
    const from = document.activeElement;
    return () => {
      if (document.activeElement !== document.body) return;
      if (from instanceof HTMLElement && from.isConnected)
        from.focus({ preventScroll: true });
    };
  }, []);
}
