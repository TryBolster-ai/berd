import { useEffect, useRef } from "react";
import {
  boundsOf,
  type Mark,
  NUMBER,
  saysOf,
  withWords,
} from "@/features/bolster-hq/markup/marks";
import type { Size } from "@/features/bolster-hq/markup/view";

export const QUESTION = "What should change here?";

const WIDTH = 280;
const HEIGHT = 34;
const GAP = 8;

/** Under the mark, over it where there is no room below, and never outside the picture. The
    words are left out of the sum, or the field would move while they are typed. */
function placeAt(mark: Mark, size: Size, zoom: number) {
  const box = boundsOf(withWords(mark, ""));
  const room = size.width * zoom;
  const width = Math.min(WIDTH, room - GAP * 2);
  const under = (box.y + box.height) * zoom + GAP;
  const over = box.y * zoom - HEIGHT - GAP - NUMBER.radius;
  const lowest = size.height * zoom - HEIGHT - GAP;
  return {
    width,
    height: HEIGHT,
    left: Math.max(GAP, Math.min(box.x * zoom, room - width - GAP)),
    top: under <= lowest ? under : over >= GAP ? over : lowest,
  };
}

/** Asks for the comment right where somebody drew. The words are on the mark while they
    are typed, so pressing anywhere else loses none of them. */
export function CommentField({
  mark,
  size,
  zoom,
  onSay,
  onKeep,
  onTakeBack,
  onLeave,
}: {
  mark: Mark;
  /** Of the picture, in its own pixels. */
  size: Size;
  zoom: number;
  onSay: (words: string) => void;
  /** Return. */
  onKeep: () => void;
  /** Escape. It is pressed after a slip, so the mark goes too. */
  onTakeBack: () => void;
  /** The keyboard went elsewhere, for whatever reason. */
  onLeave: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  return (
    <input
      ref={field}
      value={saysOf(mark)}
      onChange={(e) => onSay(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault();
        if (e.key === "Escape") onTakeBack();
        else onKeep();
      }}
      onBlur={onLeave}
      aria-label={QUESTION}
      placeholder={QUESTION}
      className="b-input absolute px-2.5"
      style={{
        ...placeAt(mark, size, zoom),
        boxShadow: "var(--b-shadow-md)",
        // The tools float over the lower end of what is seen.
        scrollMarginBottom: 72,
      }}
    />
  );
}
