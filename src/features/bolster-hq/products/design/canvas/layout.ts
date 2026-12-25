import type { Box } from "../../../markup/geometry";
import type { Mockup, Screen } from "../../types";

/* Where everything on the canvas stands. The page, the marks people draw and the
   picture that goes with a message all read it from here, so that what the product
   manager gets is what the person saw. */

export type Device = "desktop" | "phone";
export const DEVICES: Device[] = ["desktop", "phone"];

/** The sizes mock-ups are drawn for. */
export const REAL_SIZE: Record<Device, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
};

const HEIGHT = 160;
const DESKTOP = (HEIGHT * REAL_SIZE.desktop.width) / REAL_SIZE.desktop.height;
const PHONE = (HEIGHT * REAL_SIZE.phone.width) / REAL_SIZE.phone.height;
const BETWEEN = 8;
const PAIR = DESKTOP + BETWEEN + PHONE;

const LABEL = { x: 28, width: 107 };
const FIRST_COLUMN = 147;
const COLUMN = PAIR + 24;
const TOP = 26;
const ROW = 236;

/** A desktop and a phone next to each other, and the box around both. */
interface Pair extends Record<Device, Box> {
  box: Box;
}

/** How a screen looks for customers today. */
export interface LiveTile extends Pair {
  kind: "live";
  screen: Screen;
  /** The screen drawn from the code. It stands in where a picture is missing. */
  baseline: Mockup | null;
}

export interface MockupTile extends Pair {
  kind: "mockup";
  screen: Screen;
  /** The version on show: the newest, unless the person picked an older one. */
  mockup: Mockup;
}

export type Tile = LiveTile | MockupTile;

export interface Row {
  screen: Screen;
  label: Box;
  /** Versions a newer one replaced, of the mock-ups on show. */
  older: number;
  turnedDown: number;
  showsTurnedDown: boolean;
  live: LiveTile;
  mockups: MockupTile[];
  /** Where a new mock-up goes. */
  free: Box;
}

export interface Layout {
  rows: Row[];
  /** Where a new screen goes. */
  free: Box;
}

const pairAt = (column: number, row: number): Pair => {
  const x = FIRST_COLUMN + column * COLUMN;
  const y = TOP + row * ROW;
  return {
    box: { x, y, width: PAIR, height: HEIGHT },
    desktop: { x, y, width: DESKTOP, height: HEIGHT },
    phone: { x: x + DESKTOP + BETWEEN, y, width: PHONE, height: HEIGHT },
  };
};

/** Every version of each mock-up, newest first. */
export function seriesOf(mockups: Mockup[]): Mockup[][] {
  const series = new Map<string, Mockup[]>();
  for (const m of [...mockups].sort((a, b) => b.version - a.version))
    series.set(m.seriesId, [...(series.get(m.seriesId) ?? []), m]);
  // In the order they were first drawn, so a new version never moves the others.
  return [...series.values()].sort((a, b) =>
    (a.at(-1)?.createdAt ?? "").localeCompare(b.at(-1)?.createdAt ?? ""),
  );
}

export interface Shown {
  /** Screens whose turned-down mock-ups the person asked to see. */
  turnedDownOf: ReadonlySet<string>;
  /** Shown even when it is turned down, because it is the one that is open. */
  seriesId?: string;
  /** An older version of it to look at, instead of the newest. */
  mockupId?: string;
}

export function layOut(
  screens: Screen[],
  mockups: Mockup[],
  shown: Shown,
): Layout {
  const all = seriesOf(mockups);
  const rows = [...screens]
    .sort((a, b) => a.position - b.position)
    .map((screen, index): Row => {
      const here = all.filter(([newest]) => newest.screenId === screen.id);
      const drawn = here.filter(([newest]) => !newest.isBaseline);
      const visible = drawn.filter(
        ([newest]) =>
          !newest.turnedDown ||
          shown.turnedDownOf.has(screen.id) ||
          newest.seriesId === shown.seriesId,
      );
      return {
        screen,
        label: {
          ...LABEL,
          y: TOP + index * ROW,
          height: HEIGHT,
        },
        older: visible.reduce((sum, versions) => sum + versions.length - 1, 0),
        turnedDown: drawn.filter(([newest]) => newest.turnedDown).length,
        showsTurnedDown: shown.turnedDownOf.has(screen.id),
        live: {
          kind: "live",
          screen,
          baseline:
            here.find(([m]) => m.isBaseline && !m.turnedDown)?.[0] ?? null,
          ...pairAt(0, index),
        },
        mockups: visible.map((versions, column) => ({
          kind: "mockup",
          screen,
          mockup: versions.find((m) => m.id === shown.mockupId) ?? versions[0],
          ...pairAt(column + 1, index),
        })),
        free: pairAt(visible.length + 1, index).box,
      };
    });
  return {
    rows,
    free: {
      x: LABEL.x,
      y: TOP + rows.length * ROW,
      width: LABEL.width,
      height: 32,
    },
  };
}

export const tilesOf = (layout: Layout): Tile[] =>
  layout.rows.flatMap((row) => [row.live, ...row.mockups]);

export const titleOf = (tile: Tile) =>
  tile.kind === "live" ? tile.screen.name : tile.mockup.title;

/** What stands in one frame: a stored picture, a drawing, or nothing yet. */
export function lookOf(
  tile: Tile,
  device: Device,
): { picture: string } | { html: string; systemId: string } | null {
  if (tile.kind === "live") {
    const picture =
      device === "desktop"
        ? tile.screen.desktopPicture
        : tile.screen.phonePicture;
    if (picture) return { picture };
  }
  const drawing = tile.kind === "live" ? tile.baseline : tile.mockup;
  const html = device === "desktop" ? drawing?.desktopHtml : drawing?.phoneHtml;
  return drawing && html ? { html, systemId: drawing.systemId } : null;
}
