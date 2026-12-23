import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { lineAndColumn } from "./editing";
import type { Found } from "./finding";
import type { Mark } from "./marks";
import { reveal } from "./reveal";

const LIT_MS = 2_500;

/** Scrolls to places in the text, and lights one up for a moment. */
export function useReveal(text: RefObject<string>) {
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState<Mark | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const goTo = useCallback(
    ({ from }: Found) => {
      if (!scroller.current || !list.current) return;
      const { line } = lineAndColumn(text.current, from);
      const lines = text.current.split("\n");
      reveal(scroller.current, list.current, lines, line - 1);
    },
    [text],
  );

  const light = useCallback(
    (found: Found) => {
      setLit({ ...found, kind: "lit" });
      goTo(found);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setLit(null), LIT_MS);
    },
    [goTo],
  );

  return { scroller, list, lit, goTo, light };
}
