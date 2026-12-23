import type { Editor, JSONContent } from "@tiptap/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { StillPage } from "../../../version/StillPage";
import type { OpenPage } from "../../types";
import { docOf } from "./accept";
import type { Asking } from "./asking";
import { compared } from "./compare";
import { isTheirText } from "./wishes";

/** Often enough to look like writing, and not after every word. */
const DRAW_MS = 60;

/** The answer as it will look in the page. */
export function Answer({
  editor,
  page,
  asking: { answer, given, text, writing, asked },
}: {
  editor: Editor;
  page: OpenPage;
  asking: Asking;
}) {
  const shown = useEvery(answer, writing);
  const mayCompare = useMemo(
    () => !writing && asked !== null && isTheirText(asked, text, answer),
    [writing, asked, text, answer],
  );
  const [compares, setCompares] = useState(Boolean(asked?.wish.compares));
  const { schema } = editor;
  const doc = useMemo((): JSONContent => {
    const after = docOf(schema, shown, given);
    return (
      mayCompare && compares
        ? compared(docOf(schema, text, given), after)
        : after
    ).toJSON();
  }, [schema, shown, given, text, mayCompare, compares]);

  // The end is what is being written. Afterwards one reads from the top.
  const box = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: there is more of it now
  useEffect(() => {
    const el = box.current;
    if (el && writing) el.scrollTop = el.scrollHeight;
  }, [doc, writing]);

  if (!shown.trim()) return null;
  return (
    <div className="b-ask-answer">
      <div
        ref={box}
        className="b-ask-text b-scroll"
        aria-live="polite"
        aria-busy={writing}
      >
        <StillPage file={page.file()} doc={doc} label="Answer" />
      </div>
      {mayCompare && (
        <label className="b-ask-compare">
          <input
            type="checkbox"
            checked={compares}
            onChange={(e) => setCompares(e.target.checked)}
          />
          Show what is different
        </label>
      )}
    </div>
  );
}

/** A value that changes many times a second, taken over a few times a second. */
function useEvery(value: string, changing: boolean): string {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    if (!changing) return setShown(value);
    const wait = Math.max(0, last.current + DRAW_MS - Date.now());
    const timer = setTimeout(() => {
      last.current = Date.now();
      setShown(value);
    }, wait);
    return () => clearTimeout(timer);
  }, [value, changing]);
  return changing ? shown : value;
}
