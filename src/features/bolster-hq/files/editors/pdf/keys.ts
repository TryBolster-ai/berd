import type { Viewer } from "@embedpdf/viewer-react";

/* The viewer has keys for its buttons, such as Find and undo, but none to scroll, and
   it only hears them after a click in it. Here the PDF scrolls with the keys of any
   long page, and all keys work from the moment it opens. */

const LINE = 60;
/** A little of what was on screen stays there, to read on from. */
const SCREEN = 0.9;
/** Further than any PDF is long. The viewer stops at the end. */
const TO_THE_END = 1_000_000_000;

type Pressed = Pick<
  KeyboardEvent,
  "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey"
>;

/** How far a key scrolls down and to the right, or null for any other key. */
export function scrollFor(
  { key, shiftKey, metaKey, ctrlKey, altKey }: Pressed,
  height: number,
): { top: number; left: number } | null {
  if (altKey || ctrlKey) return null;
  const down = (top: number) => ({ top, left: 0 });
  // On a Mac, Command with an arrow goes to the start or the end.
  if (metaKey)
    return key === "ArrowDown"
      ? down(TO_THE_END)
      : key === "ArrowUp"
        ? down(-TO_THE_END)
        : null;
  switch (key) {
    case "ArrowDown":
      return down(LINE);
    case "ArrowUp":
      return down(-LINE);
    case "ArrowRight":
      return { top: 0, left: LINE };
    case "ArrowLeft":
      return { top: 0, left: -LINE };
    case "PageDown":
      return down(height * SCREEN);
    case "PageUp":
      return down(-height * SCREEN);
    case " ":
      return down(height * SCREEN * (shiftKey ? -1 : 1));
    case "Home":
      return down(-TO_THE_END);
    case "End":
      return down(TO_THE_END);
    default:
      return null;
  }
}

/** Buttons, fields and menus do something else with the same keys. */
const HAS_OWN_KEYS =
  "button, a, input, textarea, select, [contenteditable], [role]";

/** Listens until the result is called. `host` is the element the viewer is in. */
export function scrollWithKeys(viewer: Viewer, host: HTMLElement): () => void {
  const onKey = (e: Event) => {
    const pressed = e as KeyboardEvent;
    // Such as with a selected note, which the arrows move.
    if (pressed.defaultPrevented) return;
    if ((pressed.target as Element).closest(HAS_OWN_KEYS)) return;
    const stage = viewer.get("stage");
    const by = scrollFor(pressed, stage.getViewportSize().height);
    if (!by) return;
    pressed.preventDefault();
    stage.scrollBy(by);
  };
  // Inside, because from outside every key seems to come from the host.
  const inside = host.shadowRoot;
  inside?.addEventListener("keydown", onKey);
  return () => inside?.removeEventListener("keydown", onKey);
}

/** Gives the viewer the keys that nothing else on the page has, for the PDF that is
    the open file. */
export function passKeysOn(host: HTMLElement): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== document.body || e.defaultPrevented) return;
    const { key, code, metaKey, ctrlKey, shiftKey, altKey } = e;
    const same = new KeyboardEvent("keydown", {
      ...{ key, code, metaKey, ctrlKey, shiftKey, altKey },
      bubbles: true,
      cancelable: true,
      // It stays in the viewer, so nothing in HQ hears it twice.
      composed: false,
    });
    host.shadowRoot?.querySelector("[tabindex]")?.dispatchEvent(same);
    if (same.defaultPrevented) e.preventDefault();
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
