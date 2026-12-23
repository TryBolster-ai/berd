import { useEffect } from "react";
import { isMod } from "../../editors/useShortcuts";
import { redo, undo } from "../store/undo";

/**
 * Command+Z and Shift+Command+Z take back and repeat what this person did in a database,
 * wherever the focus is in it. Text fields keep their own undo.
 *
 * @param isAlone when nothing else is on screen, it also works while nothing has the
 *   focus, such as after a menu has deleted the column it belonged to. In a page the
 *   keys are then about the page.
 */
export function useUndoKeys(
  databaseId: string,
  box: HTMLElement | null,
  isAlone: boolean,
) {
  useEffect(() => {
    if (!box) return;
    const press = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!isMod(e) || e.altKey || e.defaultPrevented) return;
      if (key !== "z" && key !== "y") return;
      const target = e.target as HTMLElement;
      if (target.isContentEditable || target.matches("input, textarea")) return;
      if (!box.contains(target) && !(isAlone && target === document.body))
        return;
      e.preventDefault();
      void (key === "y" || e.shiftKey ? redo : undo)(databaseId);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [databaseId, box, isAlone]);
}
