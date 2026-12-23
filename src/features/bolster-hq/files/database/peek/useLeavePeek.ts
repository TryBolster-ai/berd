import { type RefObject, useEffect } from "react";
import { peekActions } from "./usePeek";

/**
 * Escape closes the row that is open beside a view, wherever the focus is, and the keys
 * then go on where the row was opened from.
 *
 * In the text of the row the first Escape selects the block, as in every page. From
 * there the next one leaves, where a page by itself would go back to writing.
 */
export function useLeavePeek(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      peekActions.close();
    };
    const beforeText = (e: KeyboardEvent) => {
      const isInText = panel.current?.contains(e.target as Element);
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
