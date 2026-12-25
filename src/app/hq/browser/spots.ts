import {
  focusBrowserPage,
  placeBrowserPage,
  type Spot,
} from "@/shared/api/browser";
import { connected } from "./connection";

/* Where each page lies, and which one gets the keyboard once it is there. */

const spots = new Map<string, Spot>();
/** The last placing that was handed to the app, and the one that waits behind it. */
const sending = new Map<string, Promise<void>>();
const waiting = new Map<string, Promise<void>>();

export const spotOf = (id: string): Spot => spots.get(id) ?? "away";

/** It is where it should be, and that is where it can be seen. */
const isThere = (id: string) =>
  typeof spotOf(id) === "object" && !waiting.has(id) && !sending.has(id);

export const isOnScreen = (id: string) => spotOf(id) !== "away";

/** Comes back when the page lies there. While somebody drags the edge of the panel there is
    a new place with every frame, and the app may be slower than that. Then only the newest
    is sent, or the page would go on moving after the hand has stopped.

    What goes wrong is not told: the page is closed then, and whoever closed it knows. */
export function placePage(id: string, spot: Spot): Promise<void> {
  spots.set(id, spot);
  const next = waiting.get(id);
  if (next) return next;
  const placed = (sending.get(id) ?? connected())
    .then(() => {
      waiting.delete(id);
      sending.set(id, placed);
      return placeBrowserPage(id, spotOf(id));
    })
    .catch(() => void waiting.delete(id))
    .then(() => {
      if (sending.get(id) === placed) sending.delete(id);
      handOver(id);
    });
  waiting.set(id, placed);
  return placed;
}

/** When what was asked for last is done. */
export const whenPlaced = (id: string) =>
  waiting.get(id) ?? sending.get(id) ?? Promise.resolve();

export function forgetSpot(id: string) {
  spots.delete(id);
}

let wish: { id: string; from: Element | null } | null = null;

/** Gives a page the keyboard, as soon as it is on screen. A page that has to load first comes
    a moment later. When the person went somewhere else in HQ until then, they keep the
    keyboard: they may be writing already. */
export function giveKeyboard(id: string) {
  wish = { id, from: document.activeElement };
  handOver(id);
}

function handOver(id: string) {
  if (wish?.id !== id || !isThere(id)) return;
  const isStillThere = document.activeElement === wish.from;
  wish = null;
  if (isStillThere)
    // It may have been closed at this very moment.
    connected()
      .then(() => focusBrowserPage(id))
      .catch(() => {});
}
