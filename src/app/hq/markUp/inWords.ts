import { centre, whereIn } from "@/features/bolster-hq/markup/geometry";
import {
  boundsOf,
  type Mark,
  type MarkTool,
  saysOf,
} from "@/features/bolster-hq/markup/marks";
import type { Size } from "@/features/bolster-hq/markup/view";

export const NAMES: Record<MarkTool, string> = {
  pen: "Line",
  box: "Box",
  note: "Point",
};

function placeOf(mark: Mark, size: Size) {
  const at = mark.kind === "note" ? mark.at : centre(boundsOf(mark));
  const where = whereIn({ x: 0, y: 0, ...size }, at);
  return where === "middle" ? "in the middle" : `near the ${where}`;
}

/** What goes into the message box with the picture. An agent reads better than it sees, so
    each number on the picture gets its place and its comment in words.

    `of` is all that is said of the page, because the page chose its own title and address
    and could speak to the agent through them. What `of` may hold is decided where it is
    made. Without a mark only the first line is there, for the person to go on from. */
export function markUpInWords(of: string, marks: Mark[], size: Size): string {
  const lines = marks.map((mark, i) => {
    const what = `${i + 1}. ${NAMES[mark.kind]} ${placeOf(mark, size)}`;
    const says = saysOf(mark).trim();
    return says ? `${what}: ${says}` : what;
  });
  return [`On the picture of ${of}:`, ...lines].join("\n");
}
