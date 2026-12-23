import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

/* Only the lines on screen are drawn in full, so a file of a hundred thousand lines
   opens and scrolls like a short one. */

export const BLOCK_SIZE = 50;
export const LINE_HEIGHT = 20;

export interface Block {
  /** The number of its first line, counted from 0. */
  first: number;
  /** Where it starts in the text. */
  at: number;
  lines: string[];
}

export function blocksOf(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let at = 0;
  for (let first = 0; first < lines.length; first += BLOCK_SIZE) {
    const part = lines.slice(first, first + BLOCK_SIZE);
    blocks.push({ first, at, lines: part });
    for (const line of part) at += line.length + 1;
  }
  return blocks;
}

/** The first child of `list` that ends below `y`. */
function childAt(list: HTMLElement, y: number): number {
  let low = 0;
  let high = list.children.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    const child = list.children[middle] as HTMLElement;
    if (child.offsetTop + child.offsetHeight > y) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** The text in blocks, and the first and last to draw: those on screen, and one more
    on each side for the next bit of scrolling. */
export function useBlocks(
  lines: string[],
  scroller: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
) {
  const blocks = useMemo(() => blocksOf(lines), [lines]);
  const [[from, to], setRange] = useState([0, 2]);

  const look = useCallback(() => {
    const view = scroller.current;
    if (!view || !list.current) return;
    const first = childAt(list.current, view.scrollTop) - 1;
    const last = childAt(list.current, view.scrollTop + view.clientHeight) + 1;
    setRange((now) =>
      now[0] === first && now[1] === last ? now : [first, last],
    );
  }, [scroller, list]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: other lines are somewhere else
  useLayoutEffect(look, [look, blocks]);

  useEffect(() => {
    const view = scroller.current;
    if (!view) return;
    view.addEventListener("scroll", look, { passive: true });
    const sizes = new ResizeObserver(look);
    sizes.observe(view);
    return () => {
      view.removeEventListener("scroll", look);
      sizes.disconnect();
    };
  }, [scroller, look]);

  return { blocks, from, to };
}
