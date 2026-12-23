/** Close enough to the end to count as reading the newest message. */
const NEAR_PX = 40;

/** Keeps the newest message in view as the conversation grows, for people who are
    reading it. Someone who scrolled up is left where they are. It watches the messages
    themselves and not only their box, because a picture that loads or a card that opens
    also moves the end. `box` is the element that scrolls, around one child. */
export function followNewest(box: HTMLElement | null) {
  const messages = box?.firstElementChild;
  if (!box || !messages) return;
  let atEnd = true;
  let last = box.scrollTop;
  const onScroll = () => {
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_PX;
    // Being told of a scroll takes a moment, and a picture may have moved the end since.
    // So only going up counts as leaving it.
    if (near || box.scrollTop < last) atEnd = near;
    last = box.scrollTop;
  };
  const follow = () => {
    if (!atEnd) return;
    box.scrollTop = box.scrollHeight;
    last = box.scrollTop;
  };
  follow();
  const grown = new ResizeObserver(follow);
  grown.observe(box);
  grown.observe(messages);
  box.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    grown.disconnect();
    box.removeEventListener("scroll", onScroll);
  };
}
