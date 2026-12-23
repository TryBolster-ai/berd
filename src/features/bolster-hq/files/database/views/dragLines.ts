import type { HqFile } from "../../types";
import { landingIn, startDrag } from "../ui/drag";
import type { ViewHere } from "../ViewContext";
import { moveRows, type RowSpot } from "./moveRows";

/**
 * Drags rows of a table or a list, which stand below each other with the names of
 * groups between them.
 *
 * @param look the line that is pulled, with data-line, data-row and data-in
 * @param rows what moves: this row, or all that are picked
 */
export function dragLines(
  e: React.PointerEvent,
  here: ViewHere,
  look: HTMLElement,
  list: HTMLElement,
  rows: HqFile[],
) {
  startDrag<RowSpot>(e, {
    look,
    landing: (_x, y) => {
      const shown = [
        ...list.querySelectorAll<HTMLElement>("[data-line], [data-group]"),
      ];
      const found = landingIn(shown, "y", y);
      if (!found) return null;
      const next = found.spot;
      const above = shown[(next ? shown.indexOf(next) : shown.length) - 1];
      const isRow = next?.dataset.line !== undefined;
      // In front of the name of a group is the end of the one above it.
      const by = isRow ? next : (above ?? next);
      return {
        ...found,
        spot: {
          group: by?.dataset.in ?? by?.dataset.group,
          before: (isRow && next.dataset.row) || null,
        },
      };
    },
    onDrop: (spot) => moveRows(here, rows, spot, look.dataset.in),
  });
}
