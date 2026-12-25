import { useEffect, useRef } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import {
  type Mark,
  saysOf,
  withWords,
} from "@/features/bolster-hq/markup/marks";
import { NumberBadge } from "@/features/bolster-hq/markup/NumberBadge";
import { QUESTION } from "./CommentField";

/** What was said about each mark, to change or take away. The picture shows only their
    numbers. When one goes, those after it move up, on the picture too. */
export function MarkList({
  marks,
  onMarks,
}: {
  marks: Mark[];
  onMarks: (next: (marks: Mark[]) => Mark[]) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  // The newest is the one being written about.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when there are more
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [marks.length]);
  return (
    <ol
      ref={list}
      aria-label="Your marks"
      className="max-h-36 overflow-y-auto b-scroll -mx-1 px-1 py-0.5 space-y-1.5"
    >
      {marks.map((mark, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: its number is what it is
        <li key={i} className="flex items-center gap-2">
          <NumberBadge number={i + 1} />
          <input
            value={saysOf(mark)}
            onChange={(e) => {
              const { value } = e.target;
              onMarks((all) =>
                all.map((one, at) => (at === i ? withWords(one, value) : one)),
              );
            }}
            aria-label={`Comment ${i + 1}`}
            placeholder={QUESTION}
            className="b-input flex-1 min-w-0 h-8 px-2.5"
          />
          <button
            type="button"
            onClick={() => onMarks((all) => all.filter((_, at) => at !== i))}
            aria-label={`Remove mark ${i + 1}`}
            title="Remove"
            className="b-icon-btn b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="x" className="w-3.5 h-3.5" />
          </button>
        </li>
      ))}
    </ol>
  );
}
