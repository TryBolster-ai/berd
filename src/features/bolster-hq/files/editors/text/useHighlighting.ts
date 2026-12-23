import { useEffect, useLayoutEffect, useReducer, useState } from "react";
import { type Highlighter, loadHighlighter } from "./highlighting";

/** Colours would keep the person waiting in a text longer than this. */
const LONGEST = 1_000_000;
/** What a frame can spare, so that typing and scrolling stay smooth. */
const FRAME_MS = 8;

/**
 * The colours of the lines up to `until`, which is as far as someone has scrolled.
 * Null while there are none. `lines` may only be another list when the text changed.
 */
export function useHighlighting(
  lines: string[],
  size: number,
  ext: string,
  dark: boolean,
  until: number,
): Highlighter["pieces"] | null {
  const [highlighter, setHighlighter] = useState<Highlighter | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const wanted = size <= LONGEST;

  useEffect(() => {
    if (!wanted) return setHighlighter(null);
    let current = true;
    loadHighlighter(ext, dark).then(
      (loaded) => current && setHighlighter(loaded),
      // Offline, for example. The text is what they came for.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [ext, dark, wanted]);

  // Before the browser draws, so a line is not first shown without its colours.
  useLayoutEffect(() => {
    if (!highlighter) return;
    highlighter.update(lines);
    let frame = 0;
    const work = () => {
      const done = highlighter.advance(until, FRAME_MS);
      redraw();
      if (!done) frame = requestAnimationFrame(work);
    };
    work();
    return () => cancelAnimationFrame(frame);
  }, [highlighter, lines, until]);

  return highlighter?.pieces ?? null;
}
