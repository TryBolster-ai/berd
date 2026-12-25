import { LINE, type Mark, NOTE, noteLines, numberAt } from "./marks";
import { NumberBadge } from "./NumberBadge";

const pathOf = (mark: Extract<Mark, { kind: "pen" }>) =>
  mark.points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join("");

/** Marks people drew. They only show here: what they point at stays under them. */
export function MarkLayer({
  marks,
  isNumbered = false,
}: {
  marks: Mark[];
  /** Each has only its number, and a point is nothing else. The comments stand in a list,
      because on a picture they would hide what they are about. */
  isNumbered?: boolean;
}) {
  return (
    <div className="pointer-events-none" aria-hidden="true">
      <svg
        className="absolute left-0 top-0 w-px h-px overflow-visible"
        fill="none"
        stroke="var(--b-red)"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <title>Your marks</title>
        {marks.map((mark, i) =>
          mark.kind === "pen" ? (
            <path
              // biome-ignore lint/suspicious/noArrayIndexKey: marks only come and go at the end
              key={i}
              d={pathOf(mark)}
              strokeWidth={LINE * mark.scale}
            />
          ) : mark.kind === "box" ? (
            <rect
              // biome-ignore lint/suspicious/noArrayIndexKey: marks only come and go at the end
              key={i}
              {...mark.box}
              rx={NOTE.radius * mark.scale}
              strokeWidth={LINE * mark.scale}
            />
          ) : null,
        )}
      </svg>
      {marks.map((mark, i) =>
        isNumbered ? (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: its number is what it is
            key={i}
            className="absolute"
            style={{
              left: numberAt(mark).x,
              top: numberAt(mark).y,
              transform: `translate(-50%, -50%) scale(${mark.scale})`,
            }}
          >
            <NumberBadge number={i + 1} />
          </div>
        ) : (
          mark.kind === "note" && (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: marks only come and go at the end
              key={i}
              className="absolute origin-top-left font-medium whitespace-pre"
              style={{
                ...NOTE_STYLE,
                left: mark.at.x,
                top: mark.at.y,
                transform: `scale(${mark.scale})`,
              }}
            >
              {noteLines(mark.text).join("\n")}
            </div>
          )
        ),
      )}
    </div>
  );
}

/** Yellow stays yellow in dark mode, so its text stays black. */
export const NOTE_STYLE = {
  background: "var(--b-yellow)",
  color: "var(--b-fixed-black)",
  fontSize: NOTE.font,
  lineHeight: `${NOTE.line}px`,
  padding: `${NOTE.padY}px ${NOTE.padX}px`,
  borderRadius: NOTE.radius,
};
