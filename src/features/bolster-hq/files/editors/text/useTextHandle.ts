import { type RefObject, useEffect, useRef } from "react";
import { followSpots } from "../../links";
import { sayWhereIAm } from "../../screen/presence";
import { type FileSelection, openFileActions } from "../../screen/useOpenFile";
import { lineAndColumn, startOfLine } from "./editing";
import { type Found, findQuote, isTextAnchor } from "./finding";

/** "line=12", in links and to say where someone is. */
export const spotOf = (line: number) => `line=${line}`;
const lineIn = (spot: string | null) =>
  Number(/^line=(\d+)$/.exec(spot ?? "")?.[1]) || null;

/** A comment on a whole page of text is about its start. */
const LONGEST_QUOTE = 2_000;

/** What the panels beside the text can ask of it, once it is `ready`. */
export function useTextHandle({
  fileId,
  ready,
  text,
  selection,
  light,
  flush,
}: {
  fileId: string;
  ready: boolean;
  text: RefObject<string>;
  selection: [number, number];
  light: (found: Found) => void;
  flush: () => Promise<void>;
}): { selected: () => FileSelection | null } {
  const range = useRef(selection);
  range.current = selection;

  const selected = useRef((): FileSelection | null => {
    const [from, to] = range.current;
    const quote = text.current.slice(from, Math.min(to, from + LONGEST_QUOTE));
    if (!quote.trim()) return null;
    const { line } = lineAndColumn(text.current, from);
    return { text: quote, anchor: { quote, line } };
  }).current;

  useEffect(() => {
    if (!ready) return;
    const goToLine = (line: number) => {
      const from = startOfLine(text.current, line);
      const end = text.current.indexOf("\n", from);
      light({ from, to: end < 0 ? text.current.length : end });
    };
    const follow = (place: string | null) => {
      const line = lineIn(place);
      if (line) goToLine(line);
    };
    const stop = followSpots(fileId, follow);
    const unregister = openFileActions.register({
      selection: selected,
      read: async () => text.current,
      flush,
      goTo(anchor) {
        if (!isTextAnchor(anchor)) return;
        const near = startOfLine(text.current, anchor.line);
        const found = findQuote(text.current, anchor, near);
        if (found) light(found);
        else goToLine(anchor.line);
      },
      follow: ({ state }) => follow(state),
    });
    return () => {
      stop();
      unregister();
    };
  }, [fileId, ready, text, light, flush, selected]);

  const { line } = lineAndColumn(text.current, selection[0]);
  useEffect(() => {
    if (!ready) return;
    const soon = setTimeout(() => sayWhereIAm(spotOf(line)), 400);
    return () => clearTimeout(soon);
  }, [ready, line]);

  return { selected };
}
