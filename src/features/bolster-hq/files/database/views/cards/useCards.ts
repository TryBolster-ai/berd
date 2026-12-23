import { useState } from "react";
import { isMod } from "../../../editors/useShortcuts";
import type { MenuEntry } from "../../../ui/Menu";
import { databaseActions } from "../../store/actions";
import { useViewHere, type ViewHere } from "../../ViewContext";
import { rowEntries, trashRows } from "../rowEntries";
import { stepRows, stepToGroup } from "../stepRows";

/* Where the arrow keys go is decided by where cards are on screen, so the same works
   for columns of cards, for a grid that fits any width, and for a month. */
const WAYS: Record<string, { x: number; y: number }> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

function nextCard(
  from: HTMLElement,
  way: { x: number; y: number },
  all: HTMLElement[],
) {
  const middle = (el: HTMLElement) => {
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  };
  const here = middle(from);
  let best: { el: HTMLElement; far: number } | null = null;
  for (const el of all) {
    if (el === from) continue;
    const at = middle(el);
    const along = (at.x - here.x) * way.x + (at.y - here.y) * way.y;
    const beside = Math.abs((at.x - here.x) * way.y + (at.y - here.y) * way.x);
    // One in the same row or column wins over one that is nearer at an angle.
    const far = along + beside * 3;
    if (along > 4 && (!best || far < best.far)) best = { el, far };
  }
  return best?.el;
}

/** Moves the card with the focus, and keeps the focus on it. */
function moveCard(
  here: ViewHere,
  card: HTMLElement,
  way: { x: number; y: number },
) {
  const { row: id, in: group } = card.dataset;
  const row = here.rows.find((r) => r.id === id);
  const box = card.closest<HTMLElement>("[data-cards]");
  if (!row || !box) return;
  const by = way.x + way.y < 0 ? -1 : 1;
  const isBoard = box.dataset.cards === "board";
  let to = group;
  if (isBoard && way.x && group !== undefined)
    to = stepToGroup(here, row, by, group) ?? group;
  else stepRows(here, [row], by, group);
  requestAnimationFrame(() =>
    [...box.querySelectorAll<HTMLElement>("[data-row]")]
      .find((el) => el.dataset.row === id && el.dataset.in === to)
      ?.focus(),
  );
}

/**
 * The right-click menu and the keys that all views with cards have.
 *
 * Where people decide the order, the element with the handlers says so with
 * data-cards: "board" for groups side by side, "list" for one after the other.
 */
export function useCards(
  moreFor?: (rowId: string, group?: string) => MenuEntry[],
) {
  const here = useViewHere();
  const [under, setUnder] = useState<{ id: string; group?: string } | null>(
    null,
  );
  const row = here.rows.find((r) => r.id === under?.id);
  const cardOf = (e: React.SyntheticEvent) =>
    (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
  return {
    entries: row
      ? rowEntries(here, [row], {
          group: under?.group,
          more: moreFor?.(row.id, under?.group),
        })
      : [],
    handlers: {
      onContextMenuCapture: (e: React.MouseEvent) => {
        const card = cardOf(e);
        if (!card) return e.stopPropagation();
        setUnder({ id: card.dataset.row ?? "", group: card.dataset.in });
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        const card = cardOf(e);
        if (!card || e.target !== card) return;
        const id = card.dataset.row ?? "";
        const way = WAYS[e.key];
        const key = e.key.toLowerCase();
        if (way && !e.altKey) {
          e.preventDefault();
          const all =
            e.currentTarget.querySelectorAll<HTMLElement>("[data-row]");
          const next = nextCard(card, way, [...all]);
          next?.focus();
          next?.scrollIntoView({ block: "nearest", inline: "nearest" });
        } else if (here.readOnly) return;
        else if (way && e.currentTarget.dataset.cards) {
          e.preventDefault();
          moveCard(here, card, way);
        } else if (isMod(e) && key === "d") {
          e.preventDefault();
          void databaseActions.duplicate(here.databaseId, [id]);
        } else if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          trashRows(here.databaseId, [id]);
        }
      },
    },
  };
}
