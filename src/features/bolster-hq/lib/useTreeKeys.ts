import { type KeyboardEvent, useId, useRef, useState } from "react";

interface Row {
  depth: number;
  /** Null when there is nothing to open. */
  open: boolean | null;
}

/** What the keys do. What is left out is left to the browser. */
interface Doing<R> {
  open: (row: R) => void;
  toggle: (row: R, open: boolean) => void;
  /** One place up or down among those beside it, with Alt. */
  reorder: (row: R, by: 1 | -1) => void;
  rename: (row: R) => void;
  remove: (row: R) => void;
}

/**
 * The keyboard in a tree of the sidebar: arrows go through it, open and close, Enter
 * opens, F2 renames, Delete takes away, Shift+F10 or the menu key opens its menu. The tree keeps the focus itself and only says
 * which line the keyboard is on, because lines off the screen are not drawn.
 *
 * @param keyOf what stays the same about a line while others come and go
 * @param show scrolls a line into view
 */
export function useTreeKeys<R extends Row>(
  rows: R[],
  keyOf: (row: R) => string,
  show: (index: number) => void,
  doing: Doing<R>,
) {
  const treeId = useId();
  const [cursor, setCursor] = useState<string | null>(null);
  const at = rows.findIndex((r) => keyOf(r) === cursor);
  const goTo = (index: number) => {
    const to = Math.max(0, Math.min(rows.length - 1, index));
    if (!rows[to]) return;
    setCursor(keyOf(rows[to]));
    show(to);
  };

  /** The menu that a right click on the line opens. It gives the focus back, and then
      the keyboard is still on that line. */
  const inMenu = useRef(false);
  const openMenu = () => {
    const line = document.getElementById(`${treeId}-${at}`);
    if (!line) return;
    inMenu.current = true;
    const { left, bottom } = line.getBoundingClientRect();
    line.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: left + 24,
        clientY: bottom,
      }),
    );
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey) return;
    const row = rows[at];
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key] as 1 | -1 | undefined;
    if (step && e.altKey) {
      if (row) doing.reorder(row, step);
    } else if (step) goTo(at + step);
    else if (e.key === "Home") goTo(0);
    else if (e.key === "End") goTo(rows.length - 1);
    else if (!row) return;
    else if (e.key === "ArrowRight") {
      if (row.open === false) doing.toggle(row, true);
      else if (row.open) goTo(at + 1);
    } else if (e.key === "ArrowLeft") {
      if (row.open) doing.toggle(row, false);
      // To what it is in: the last line before it that is further out.
      else if (row.depth > 0)
        goTo(rows.findLastIndex((r, i) => i < at && r.depth < row.depth));
    } else if (e.key === "Enter" || e.key === " ") doing.open(row);
    else if (e.key === "F2") doing.rename(row);
    // A Mac does nothing with these. Windows sends a right click on the tree instead.
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))
      openMenu();
    else if (e.key === "Delete" || e.key === "Backspace") doing.remove(row);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return {
    /** The line the keyboard is on, or -1. */
    at,
    lineId: (index: number) => `${treeId}-${index}`,
    tree: {
      tabIndex: rows.length ? 0 : -1,
      "aria-activedescendant": at < 0 ? undefined : `${treeId}-${at}`,
      onKeyDown,
      onContextMenu: (e: React.MouseEvent) => {
        if (e.target !== e.currentTarget || at < 0) return;
        e.preventDefault();
        e.stopPropagation();
        openMenu();
      },
      onFocus: (e: React.FocusEvent) => {
        inMenu.current = false;
        if (e.target === e.currentTarget && at < 0) goTo(0);
      },
      onBlur: () => {
        if (!inMenu.current) setCursor(null);
      },
    },
  };
}
