/** What the keyboard can be on. */
const STOPS = 'input, textarea, select, button, a[href], [tabindex="0"]';

/**
 * A ref for pop-ups whose contents change while they are open, such as a menu with a
 * second page behind a line.
 *
 * When the thing that has the keyboard goes away, browsers put the keyboard nowhere:
 * typing the name of a new column did nothing, and Escape and Tab started somewhere
 * else in HQ. It goes to the first thing that is there now, and what is in a field is
 * selected, so that typing replaces it. A part that takes the keyboard itself keeps it.
 */
export function keepFocus(panel: HTMLElement | null) {
  if (!panel) return;
  let last: Element | null = null;
  const remember = (e: FocusEvent) => {
    last = e.target as Element;
  };
  const changes = new MutationObserver(() => {
    if (!last || last.isConnected) return;
    if (document.activeElement !== document.body) return;
    const first = [...panel.querySelectorAll<HTMLElement>(STOPS)].find(
      (el) => !el.matches(':disabled, [tabindex="-1"]'),
    );
    (first ?? panel).focus();
    if (first instanceof HTMLInputElement) first.select();
  });
  panel.addEventListener("focusin", remember);
  changes.observe(panel, { childList: true, subtree: true });
  return () => {
    panel.removeEventListener("focusin", remember);
    changes.disconnect();
  };
}
