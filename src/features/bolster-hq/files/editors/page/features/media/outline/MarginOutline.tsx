import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { AlongThePage } from "../../inline/common/AlongThePage";
import { showBlock } from "../../blocks/spots";
import { blockEl } from "../../inline/common/blocks";
import { type Heading, watchHeadings } from "./headings";

/** Fewer are easy to see without it. */
const LEAST = 3;
/** Free space it needs beside the text. */
const ROOM = 56;

/** The last heading in the upper third of the screen, or the first one while the page is
    at its top, where they begin to read whatever else can be seen already. */
function headingInView(editor: Editor, headings: Heading[], scroller: Element) {
  const { top, height } = scroller.getBoundingClientRect();
  const line = top + height * 0.35;
  let current = headings[0]?.id ?? null;
  if (scroller.scrollTop === 0) return current;
  for (const { id } of headings) {
    const el = blockEl(editor, id);
    if (el && el.getBoundingClientRect().top > line) break;
    if (el) current = id;
  }
  return current;
}

/** In the margin of a wide screen: a dash for each heading, and their names when a
    mouse or the keyboard gets there. */
export function MarginOutline({ editor }: { editor: Editor }) {
  const probe = useRef<HTMLSpanElement>(null);
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [hasRoom, setHasRoom] = useState(false);
  useEffect(() => watchHeadings(editor, setHeadings), [editor]);

  const isShown = hasRoom && headings.length >= LEAST;
  useEffect(() => {
    const scroller = probe.current?.closest(".b-page-scroll");
    const box = probe.current?.offsetParent;
    if (!scroller || !box) return;
    const measure = () => {
      const right = scroller.getBoundingClientRect().right;
      setHasRoom(right - box.getBoundingClientRect().right >= ROOM);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(scroller);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const scroller = probe.current?.closest(".b-page-scroll");
    if (!isShown || !scroller) return;
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setCurrent(headingInView(editor, headings, scroller)),
      );
    };
    look();
    scroller.addEventListener("scroll", look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", look);
    };
  }, [editor, headings, isShown]);

  return (
    <>
      <span ref={probe} className="b-probe" />
      {isShown && (
        <AlongThePage className="b-outline-place">
          <nav className="b-outline" aria-label="Contents">
            <div className="b-outline-dashes" aria-hidden="true">
              {headings.map(({ id, depth }) => (
                <span
                  key={id}
                  className={cn(
                    "b-outline-dash",
                    id === current && "is-current",
                  )}
                  style={{ width: 18 - depth * 4 }}
                />
              ))}
            </div>
            <div className="b-card b-scroll b-outline-list">
              {headings.map(({ id, text, depth }) => (
                <button
                  key={id}
                  type="button"
                  className={cn(
                    "b-outline-line",
                    id === current && "is-current",
                  )}
                  aria-current={id === current ? "location" : undefined}
                  style={{ paddingLeft: 10 + depth * 12 }}
                  onClick={() => showBlock(editor, id)}
                >
                  {text}
                </button>
              ))}
            </div>
          </nav>
        </AlongThePage>
      )}
    </>
  );
}
