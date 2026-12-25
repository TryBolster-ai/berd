import {
  type Box,
  centre,
  gap,
  holds,
  type Point,
} from "../../../markup/geometry";
import { boundsOf, type Mark, type MarkTool } from "../../../markup/marks";
import {
  DEVICES,
  type Device,
  type Layout,
  type Tile,
  tilesOf,
  titleOf,
} from "./layout";

/** How near a note has to stand to a box or a line to be about it, in screen pixels. */
const NEAR = 28;

export interface Pointed {
  /** Such as: Box on "Calendar", desktop, near the top left */
  about: string;
  /** What the note next to it says. */
  says: string;
  tile: Tile | null;
}

const NAMES: Record<MarkTool, string> = {
  pen: "Line",
  box: "Box",
  note: "Note",
};

const placeIn = (box: Box, { x, y }: Point) => {
  const third = (part: number, names: [string, string, string]) =>
    names[Math.min(2, Math.max(0, Math.floor(part * 3)))];
  const words = [
    third((y - box.y) / box.height, ["top", "", "bottom"]),
    third((x - box.x) / box.width, ["left", "", "right"]),
  ].filter(Boolean);
  return `near the ${words.join(" ") || "middle"}`;
};

function whereIs(mark: Mark, tiles: Tile[]): Omit<Pointed, "says"> {
  const at = centre(boundsOf(mark));
  const name = NAMES[mark.kind];
  const near = tiles
    .map((tile) => ({
      tile,
      far: gap(tile.box, { ...at, width: 0, height: 0 }),
    }))
    .sort((a, b) => a.far - b.far)[0];
  if (!near) return { about: `${name} on the empty canvas`, tile: null };
  const { tile } = near;
  const called =
    tile.kind === "live"
      ? `"${titleOf(tile)}" as it is now`
      : `"${titleOf(tile)}"`;
  const device = DEVICES.find((d: Device) => holds(tile[d], at));
  return {
    about: device
      ? `${name} on ${called}, ${device}, ${placeIn(tile[device], at)}`
      : `${name} next to ${called}`,
    tile,
  };
}

/** What each mark points at, in words, because a product manager reads better than it
    sees. HQ can say which mock-up and where on it, but not which button: mock-ups are
    shown closed off, and the picture shows the rest. */
export function describeMarks(marks: Mark[], layout: Layout): Pointed[] {
  const tiles = tilesOf(layout);
  const shapes = marks.filter((m) => m.kind !== "note");
  const said = new Map<Mark, string[]>(shapes.map((m) => [m, []]));
  const alone = new Set<Mark>();
  for (const note of marks) {
    if (note.kind !== "note") continue;
    const nearest = shapes
      .map((shape) => ({ shape, far: gap(boundsOf(shape), boundsOf(note)) }))
      // Of two at the same distance the one without a note is meant.
      .sort(
        (a, b) =>
          a.far - b.far ||
          (said.get(a.shape)?.length ?? 0) - (said.get(b.shape)?.length ?? 0),
      )[0];
    if (nearest && nearest.far <= NEAR * note.scale)
      said.get(nearest.shape)?.push(note.text);
    else alone.add(note);
  }
  return marks.flatMap((mark) => {
    if (mark.kind !== "note")
      return [
        { ...whereIs(mark, tiles), says: (said.get(mark) ?? []).join(". ") },
      ];
    return alone.has(mark)
      ? [{ ...whereIs(mark, tiles), says: mark.text }]
      : [];
  });
}

export const inWords = ({ about, says }: Pointed) =>
  says ? `${about}: ${says}` : about;
