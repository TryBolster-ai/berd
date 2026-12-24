/** Close enough to the end to count as reading the newest message. */
const NEAR_PX = 40;

/* Keeps the newest message in view while the text box below grows, a picture loads or
   an agent writes its answer. Someone who has scrolled up to read is left where they
   are. Used as a ref, so it starts again when the list reappears. */
export function stickToBottom(el: HTMLElement | null) {
  if (!el || typeof ResizeObserver === "undefined") return;
  let atEnd = true;
  const onScroll = () => {
    atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_PX;
  };
  const stick = () => {
    if (atEnd) el.scrollTop = el.scrollHeight;
  };
  const resized = new ResizeObserver(stick);
  resized.observe(el);
  const written = new MutationObserver(stick);
  written.observe(el, { childList: true, characterData: true, subtree: true });
  el.addEventListener("scroll", onScroll, { passive: true });
  // Load events do not bubble.
  el.addEventListener("load", stick, true);
  return () => {
    resized.disconnect();
    written.disconnect();
    el.removeEventListener("scroll", onScroll);
    el.removeEventListener("load", stick, true);
  };
}
