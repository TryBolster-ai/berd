import { BLOCK_SIZE, LINE_HEIGHT } from "./useBlocks";

/** Where a line is drawn, from the top of the list. Most lines are not drawn in full,
    and long ones can take up several rows. */
function topOf(list: HTMLElement, lines: string[], line: number): number {
  const first = line - (line % BLOCK_SIZE);
  const block = list.children[first / BLOCK_SIZE] as HTMLElement | undefined;
  if (!block) return 0;
  const drawn = block.children[line - first] as HTMLElement | undefined;
  if (drawn) return drawn.offsetTop;
  const words = block.firstChild;
  if (!words) return block.offsetTop + (line - first) * LINE_HEIGHT;
  const letters = lines
    .slice(first, line)
    .reduce((n, l) => n + l.length + 1, 0);
  const place = document.createRange();
  place.setStart(words, letters);
  return (
    block.offsetTop +
    place.getBoundingClientRect().top -
    block.getBoundingClientRect().top
  );
}

/** Scrolls a line into view, a little above the middle, unless it is there already.
    Then sideways to the mark that is lit up, once that is drawn. */
export function reveal(
  scroller: HTMLElement,
  list: HTMLElement,
  lines: string[],
  line: number,
) {
  const top = topOf(list, lines, line);
  const { scrollTop, clientHeight } = scroller;
  if (
    top < scrollTop + LINE_HEIGHT ||
    top > scrollTop + clientHeight - 3 * LINE_HEIGHT
  )
    scroller.scrollTop = top - clientHeight / 3;
  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      list
        .querySelector("[data-here]")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    ),
  );
}
