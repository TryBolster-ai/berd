import { type RefObject, useEffect, useRef } from "react";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** The key for shortcuts on this computer. */
export const isMod = (e: { metaKey: boolean; ctrlKey: boolean }) =>
  isMac ? e.metaKey : e.ctrlKey;

/**
 * Keys for the open file. They also work before someone clicked in it, but not while
 * they type in a panel or a dialog.
 *
 * @param run gets the key, and whether Command or Control and Shift are down. True
 *   when it did something.
 */
export function useShortcuts(
  box: RefObject<HTMLElement | null>,
  run: (key: string, mod: boolean, shift: boolean) => boolean,
) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.defaultPrevented || !box.current) return;
      const target = e.target as Node;
      if (target !== document.body && !box.current.contains(target)) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (latest.current(key, isMod(e), e.shiftKey)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [box]);
}
