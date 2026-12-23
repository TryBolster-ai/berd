import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { ViewHere } from "../../ViewContext";
import { clear, copied, paste } from "./commands";
import { readCells } from "./clipboard";
import { type Grid, type GridState, RESTING } from "./grid";
import type { RowLine } from "./lines";
import { boxOf, type Range } from "./range";

/**
 * What is selected in a table, and the clipboard for it.
 *
 * @param table takes the keys. The cells themselves never have the focus, so that it is
 *   not lost when a row leaves the screen
 * @param reveal brings a cell into sight
 */
export function useGrid(
  here: ViewHere,
  lines: RowLine[],
  table: RefObject<HTMLElement | null>,
  reveal: (range: Range) => void,
) {
  const [state, setState] = useState<GridState>(RESTING);
  const sheet = useMemo(
    () => ({
      lines: lines.map((l) => l.key),
      columns: here.columns.map((c) => c.id),
    }),
    [lines, here.columns],
  );
  const grid: Grid = {
    here,
    lines,
    sheet,
    state,
    box: boxOf(state.range, sheet),
    set: (change) => setState((s) => ({ ...s, ...change })),
    select: (range) => {
      setState((s) => ({ ...s, range, editing: null, picked: new Set() }));
      if (range) reveal(range);
    },
    chosenRows: () => {
      const { picked } = state;
      // A row with two tags is there twice.
      if (picked.size > 0)
        return [...new Set(here.rows)].filter((r) => picked.has(r.id));
      const box = boxOf(state.range, sheet);
      return box ? lines.slice(box.top, box.bottom + 1).map((l) => l.row) : [];
    },
    focus: () => table.current?.focus({ preventScroll: true }),
  };
  // For what happens later, such as the end of a drag.
  const latest = useRef(grid);
  latest.current = grid;
  const now = useRef(() => latest.current).current;

  useEffect(() => {
    // Not from a field that is open over the table, which has its own clipboard. The
    // event itself does not come from the table, because no text is selected in it.
    const isOurs = () =>
      table.current !== null && document.activeElement === table.current;
    const onCopy = (e: ClipboardEvent) => {
      const cells = isOurs() && copied(now());
      if (!cells) return;
      e.preventDefault();
      e.stopPropagation();
      for (const [type, data] of Object.entries(cells))
        e.clipboardData?.setData(type, data);
      if (e.type === "cut" && now().state.picked.size === 0) clear(now());
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!isOurs() || !e.clipboardData) return;
      const cells = readCells(
        e.clipboardData.getData("text/plain"),
        e.clipboardData.getData("text/html"),
      );
      e.preventDefault();
      e.stopPropagation();
      if (cells) void paste(now(), cells);
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, [table, now]);

  return { grid, now };
}
