import type { HqFile } from "../../../types";
import { landingIn, startDrag } from "../../ui/drag";
import type { ViewHere } from "../../ViewContext";
import { moveRows, type RowSpot } from "../moveRows";

/** Drags a card to another place or another group. */
export function dragCard(
  e: React.PointerEvent<HTMLElement>,
  here: ViewHere,
  row: HqFile,
  from: string,
) {
  const card = e.currentTarget;
  const board = card.closest<HTMLElement>("[data-board]");
  if (!board || here.readOnly) return;
  startDrag<RowSpot>(e, {
    look: card,
    landing: (x, y) => {
      const columns = [
        ...board.querySelectorAll<HTMLElement>("[data-board-group]"),
      ];
      // Above and below a column counts as in it.
      const column =
        columns.find((c) => {
          const b = c.getBoundingClientRect();
          return x >= b.left - 6 && x < b.right + 6;
        }) ?? null;
      if (!column) return null;
      const group = column.dataset.boardGroup ?? "";
      const cards = [...column.querySelectorAll<HTMLElement>("[data-item]")];
      const found = landingIn(cards, "y", y);
      // In a sorted view a card finds its own place.
      if (found && here.view.sorts.length === 0)
        return {
          ...found,
          spot: { group, before: found.spot?.dataset.item ?? null },
        };
      const { left, top, width, height } = column.getBoundingClientRect();
      return {
        spot: { group, before: null },
        mark: { left, top, width, height },
        isBox: true,
      };
    },
    onDrop: (spot) => {
      if (spot.before !== row.id) moveRows(here, [row], spot, from);
    },
  });
}
