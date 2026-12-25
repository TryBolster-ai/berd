import { NUMBER } from "./marks";

/** The number of a mark, the same on the picture and in the list of comments, so that the
    eye finds one from the other. Yellow with a red ring, because it has to be seen on a
    page of any colour. */
export function NumberBadge({ number }: { number: number }) {
  return (
    <span
      className="grid place-items-center shrink-0 rounded-full font-semibold tabular-nums"
      style={{
        width: NUMBER.radius * 2,
        height: NUMBER.radius * 2,
        fontSize: NUMBER.font,
        lineHeight: 1,
        background: "var(--b-yellow)",
        color: "var(--b-fixed-black)",
        border: `${NUMBER.ring}px solid var(--b-red)`,
      }}
    >
      {number}
    </span>
  );
}
