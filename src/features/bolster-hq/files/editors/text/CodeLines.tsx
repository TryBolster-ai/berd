import { memo, type RefObject } from "react";
import type { Piece } from "./highlighting";
import { cutAtMarks, type Mark, marksIn } from "./marks";
import { type Block, LINE_HEIGHT, useBlocks } from "./useBlocks";
import { useHighlighting } from "./useHighlighting";

/* The text as it is drawn: numbers, colours and what is lit up. The text field lies
   over it with see-through letters and does the typing, the caret and selecting, so
   those work as they do everywhere. Both must break lines at the same places, which
   is why they share a font and why nothing here is bold. */

const NONE: Mark[] = [];

const MARK_LOOKS = {
  found: { background: "var(--b-blueprint-100)", borderRadius: 2 },
  here: {
    background: "var(--b-blueprint-100)",
    borderRadius: 2,
    boxShadow: "0 0 0 2px var(--b-focus)",
  },
  lit: { background: "var(--b-blueprint-100)" },
};

export function CodeLines({
  lines,
  size,
  ext,
  dark,
  marks,
  wrap,
  scroller,
  list,
}: {
  lines: string[];
  /** Of the text, in letters. */
  size: number;
  ext: string;
  dark: boolean;
  marks: Mark[];
  wrap: boolean;
  scroller: RefObject<HTMLElement | null>;
  list: RefObject<HTMLDivElement | null>;
}) {
  const { blocks, from, to } = useBlocks(lines, scroller, list);
  const end = blocks[Math.min(to, blocks.length - 1)];
  const pieces = useHighlighting(
    lines,
    size,
    ext,
    dark,
    end.first + end.lines.length,
  );
  return (
    <div ref={list} aria-hidden="true">
      {blocks.map((block, i) => {
        const shown = i >= from && i <= to;
        return (
          <div
            key={block.first}
            style={{
              height: wrap ? undefined : block.lines.length * LINE_HEIGHT,
            }}
          >
            {shown ? (
              <Lines block={block} marks={marks} pieces={pieces} />
            ) : (
              // Only there to take up the height that the lines will have. The last
              // letter has no width and keeps an empty last line.
              wrap && `${block.lines.join("\n")}\u200b`
            )}
          </div>
        );
      })}
    </div>
  );
}

function Lines({
  block,
  marks,
  pieces,
}: {
  block: Block;
  marks: Mark[];
  pieces: ((line: number) => Piece[] | null) | null;
}) {
  let start = block.at;
  return block.lines.map((text, i) => {
    const at = start;
    start += text.length + 1;
    const number = block.first + i + 1;
    const here = marks.length > 0 ? marksIn(marks, at, start) : NONE;
    return (
      <Line
        key={number}
        number={number}
        text={text}
        pieces={pieces?.(number - 1) ?? null}
        marks={here.length > 0 ? here : NONE}
      />
    );
  });
}

const Line = memo(function Line({
  number,
  text,
  pieces,
  marks,
}: {
  number: number;
  text: string;
  /** Null when it has no colours, or not yet. */
  pieces: Piece[] | null;
  marks: Mark[];
}) {
  return (
    <div style={{ minHeight: LINE_HEIGHT }}>
      <div className="sticky left-0 w-0 h-0">
        <span
          className="absolute text-right pr-4"
          style={{
            right: 0,
            width: "var(--gutter)",
            height: LINE_HEIGHT,
            background: "var(--b-white)",
            color: "var(--b-pitch-400)",
          }}
        >
          {number}
        </span>
      </div>
      {cutAtMarks(pieces ?? [{ text }], marks).map((piece, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: they have no other name
          key={i}
          data-here={piece.mark && piece.mark !== "found" ? "" : undefined}
          style={{
            color: piece.color,
            ...(piece.mark && MARK_LOOKS[piece.mark]),
          }}
        >
          {piece.text}
        </span>
      ))}
    </div>
  );
});
